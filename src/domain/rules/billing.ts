// SPDX-License-Identifier: MIT
/**
 * Billing findings (M3-11 and the billing cases planted in the dataset). Counts and days.
 * Never money (D-21). Hours, when shown, stay out of the order-to-activate total.
 */

import type { CorrelatedOrder } from "../correlation.ts";
import type { BillingCharge, Finding, ImpactConfig } from "../model.ts";
import type { OrderCharge } from "../totals.ts";
import { buildFinding, ms, periodEnd } from "./build.ts";
import type { RuleContext } from "./index.ts";

export const R07_ID = "R07";
export const R07_TITLE = "Activated but not billed";
export const R07_VERSION = "R07@1";

export const R08_ID = "R08";
export const R08_TITLE = "Billing starts before activation";
export const R08_VERSION = "R08@1";

export const R09_ID = "R09";
export const R09_TITLE = "Credit on an activation that failed";
export const R09_VERSION = "R09@1";

export const R21_ID = "R21";
export const R21_TITLE = "Equipment with no charge line";
export const R21_VERSION = "R21@1";

const DAY = 86_400_000;

function succeeded(entry: CorrelatedOrder) {
  return entry.attempts
    .filter((a) => a.item.state === "succeeded")
    .sort((a, b) => ms(a.item.startedAt) - ms(b.item.startedAt));
}

function serviceCharges(entry: CorrelatedOrder): BillingCharge[] {
  return entry.charges.filter((c) => c.kind === "recurring" || c.kind === "one_off");
}

function records(entry: CorrelatedOrder, charge?: BillingCharge) {
  const refs = [];
  const order = entry.order.provenance;
  if (order) refs.push({ system: "OMS" as const, externalId: order.externalId, endpoint: order.endpoint });
  const attempt = succeeded(entry)[0]?.item.provenance;
  if (attempt) {
    refs.push({ system: "PROV" as const, externalId: attempt.externalId, endpoint: attempt.endpoint });
  }
  if (charge?.provenance) {
    refs.push({
      system: "BILL" as const,
      externalId: charge.provenance.externalId,
      endpoint: charge.provenance.endpoint,
    });
  }
  return refs;
}

interface R07Hit {
  ref: string;
  entry: CorrelatedOrder;
  days: number;
}

export function scanR07(
  orders: readonly CorrelatedOrder[],
  _config: ImpactConfig,
  context?: RuleContext,
): R07Hit[] {
  const end = periodEnd(orders, context);
  const hits: R07Hit[] = [];
  for (const entry of orders) {
    const ok = succeeded(entry);
    if (ok.length === 0 || serviceCharges(entry).length > 0) continue;
    const at = ms(ok[0].item.endedAt ?? ok[0].item.startedAt);
    const days = Number.isNaN(at) || end <= at ? 0 : (end - at) / DAY;
    hits.push({ ref: entry.order.orderRef, entry, days });
  }
  return hits;
}

export function detectR07(
  orders: readonly CorrelatedOrder[],
  config: ImpactConfig,
  context?: RuleContext,
): Finding | null {
  // No export is not the same as an export with no charge line.
  if (context?.billingRead === false) return null;
  const hits = scanR07(orders, config, context);
  if (hits.length === 0) return null;
  const days = hits.reduce((sum, h) => sum + h.days, 0);
  return buildFinding({
    id: R07_ID,
    version: R07_VERSION,
    title: R07_TITLE,
    plain: "The service was switched on and the billing export has no charge for the order. " +
      "The days are how long that service has run without a charge line.",
    where: "BILL",
    refs: hits.map((h) => h.ref),
    population: orders.length,
    note: (ref) => {
      const hit = hits.find((h) => h.ref === ref)!;
      return `activated, no charge; ${hit.days.toFixed(1)} days without a charge line`;
    },
    records: (ref) => records(hits.find((h) => h.ref === ref)!.entry),
    inTotal: false,
    hours: 0,
    formula: "days = from the successful activation to the end of the period; no hours, no money",
    termName: "Orders activated with no charge line",
    observed: hits.length,
    breakdown: { daysWithoutCharge: Math.round(days * 10) / 10 },
    days,
    recommendation: "Start the charge from the activation date, or record why the service is free.",
    fix: "emit a charge line when activation succeeds",
    mechanism: "only orders with a successful activation and no recurring or one-off charge",
  });
}

export function chargesR07(): OrderCharge[] {
  return [];
}

export function detectR08(
  orders: readonly CorrelatedOrder[],
  _config: ImpactConfig,
): Finding | null {
  const hits: { ref: string; entry: CorrelatedOrder; hours: number; charge: BillingCharge }[] = [];
  for (const entry of orders) {
    const ok = succeeded(entry);
    if (ok.length === 0) continue;
    const started = ms(ok[0].item.startedAt);
    const early = serviceCharges(entry)
      .map((c) => ({ c, at: ms(c.billedAt) }))
      .filter((x) => !Number.isNaN(x.at) && x.at < started)
      .sort((a, b) => a.at - b.at)[0];
    if (!early) continue;
    hits.push({
      ref: entry.order.orderRef,
      entry,
      hours: (started - early.at) / 3_600_000,
      charge: early.c,
    });
  }
  if (hits.length === 0) return null;
  return buildFinding({
    id: R08_ID,
    version: R08_VERSION,
    title: R08_TITLE,
    plain: "A charge line starts before the service was switched on.",
    where: "BILL",
    refs: hits.map((h) => h.ref),
    population: orders.length,
    note: (ref) => {
      const hit = hits.find((h) => h.ref === ref)!;
      return `charge ${hit.hours.toFixed(1)} h before the activation`;
    },
    records: (ref) => {
      const hit = hits.find((h) => h.ref === ref)!;
      return records(hit.entry, hit.charge);
    },
    inTotal: false,
    hours: 0,
    formula: "orders whose charge starts before the successful activation; no money",
    termName: "Orders billed before they were activated",
    recommendation: "Move the charge start to the activation, or explain the early charge.",
    fix: "start the charge when activation succeeds",
    mechanism: "the earliest service charge is before the first successful attempt",
  });
}

export function chargesR08(): OrderCharge[] {
  return [];
}

export function detectR09(orders: readonly CorrelatedOrder[]): Finding | null {
  const hits: { ref: string; entry: CorrelatedOrder; charge: BillingCharge }[] = [];
  for (const entry of orders) {
    if (succeeded(entry).length > 0) continue;
    const credit = entry.charges.find((c) => c.kind === "credit");
    if (!credit) continue;
    hits.push({ ref: entry.order.orderRef, entry, charge: credit });
  }
  if (hits.length === 0) return null;
  return buildFinding({
    id: R09_ID,
    version: R09_VERSION,
    title: R09_TITLE,
    plain: "A credit was issued for an order whose activation never succeeded.",
    where: "BILL",
    refs: hits.map((h) => h.ref),
    population: orders.length,
    note: () => "credit, and no successful activation",
    records: (ref) => {
      const hit = hits.find((h) => h.ref === ref)!;
      return records(hit.entry, hit.charge);
    },
    inTotal: false,
    hours: 0,
    formula: "orders with a credit and no successful activation; the credit is counted, not priced",
    termName: "Credits on activations that failed",
    recommendation: "Tie each credit to the failed attempt and confirm it was owed.",
    fix: "issue a credit only against an activation that failed and was not retried successfully",
    mechanism: "a credit on an order that later activated is not in this list",
  });
}

export function chargesR09(): OrderCharge[] {
  return [];
}

export function detectR21(orders: readonly CorrelatedOrder[]): Finding | null {
  const hits = orders.filter((entry) => {
    const hasTerminal = entry.serviceOrders.some((s) => s.item.terminalSerial);
    const billed = serviceCharges(entry).length > 0;
    const equipment = entry.charges.some((c) => c.kind === "equipment");
    return hasTerminal && billed && !equipment;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R21_ID,
    version: R21_VERSION,
    title: R21_TITLE,
    plain: "The order has a terminal and a service charge, and no equipment charge line.",
    where: "BILL",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => "terminal installed, service charged, no equipment line",
    records: (ref) => records(hits.find((h) => h.order.orderRef === ref)!),
    inTotal: false,
    hours: 0,
    formula: "orders with a terminal and a service charge and no equipment line; no money",
    termName: "Orders missing an equipment charge line",
    recommendation: "Add the equipment line, or record that the terminal was not sold.",
    fix: "emit an equipment line for every installed terminal that is billed",
    mechanism: "orders with no service charge are left to the unbilled finding",
  });
}

export function chargesR21(): OrderCharge[] {
  return [];
}
