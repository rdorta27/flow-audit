// SPDX-License-Identifier: MIT
/**
 * R06, a non-terminal order that nobody has touched for longer than the threshold (M3-10).
 * An open activity or a declared pause is not silence. Days without service are listed apart
 * from the hour estimate. The hours stay out of the order-to-activate total: the same orders
 * are already charged by R03 when the silence is an expired timer.
 */

import type { CorrelatedOrder } from "../correlation.ts";
import { isTerminal, type Finding, type ImpactConfig } from "../model.ts";
import type { OrderCharge } from "../totals.ts";
import { activitiesOf, buildFinding, ms, periodEnd, provRecord } from "./build.ts";
import type { RuleContext } from "./index.ts";

export const R06_ID = "R06";
export const R06_TITLE = "Order stuck with no later event";
export const R06_VERSION = "R06@1";
const FORMULA =
  "hours = stuck × manual_minutes / 60; days without service are listed apart and are not in the hours";

const DAY = 86_400_000;

interface Hit {
  ref: string;
  entry: CorrelatedOrder;
  days: number;
  state: string;
}

function scan(orders: readonly CorrelatedOrder[], config: ImpactConfig, context?: RuleContext): Hit[] {
  const end = periodEnd(orders, context);
  const threshold = config.thresholds.stuckAfterHours;
  const paused = new Set(config.rules?.r06?.pausedStates ?? ["SUSPENDED"]);
  const hits: Hit[] = [];
  for (const entry of orders) {
    if (isTerminal(entry.order.state) || paused.has(entry.order.state)) continue;
    if (entry.processes.some((p) => p.item.suspended || p.item.state === "SUSPENDED")) continue;
    const activities = activitiesOf(entry);
    if (activities.some((a) => a.endedAt === null)) continue;
    let last = ms(entry.order.submittedAt);
    const stamp = (value: string | null | undefined) => {
      const t = ms(value);
      if (!Number.isNaN(t) && t > last) last = t;
    };
    for (const so of entry.serviceOrders) stamp(so.item.createdAt);
    for (const process of entry.processes) {
      stamp(process.item.startedAt);
      stamp(process.item.endedAt);
    }
    for (const activity of activities) {
      stamp(activity.startedAt);
      stamp(activity.endedAt);
    }
    for (const attempt of entry.attempts) {
      stamp(attempt.item.startedAt);
      stamp(attempt.item.endedAt);
    }
    if (Number.isNaN(last) || end <= last) continue;
    const hours = (end - last) / 3_600_000;
    if (hours <= threshold) continue;
    hits.push({ ref: entry.order.orderRef, entry, days: (end - last) / DAY, state: entry.order.state });
  }
  return hits;
}

export function detectR06(
  orders: readonly CorrelatedOrder[],
  config: ImpactConfig,
  context?: RuleContext,
): Finding | null {
  const hits = scan(orders, config, context);
  if (hits.length === 0) return null;
  const days = hits.reduce((sum, h) => sum + h.days, 0);
  const hours = hits.length * config.rates.manualMinutes / 60;
  return buildFinding({
    id: R06_ID,
    version: R06_VERSION,
    title: R06_TITLE,
    plain: "The order is not finished and no system has recorded anything about it for longer " +
      "than the threshold, so it is waiting with nobody pushing it.",
    where: "OMS",
    refs: hits.map((h) => h.ref),
    population: orders.length,
    note: (ref) => {
      const hit = hits.find((h) => h.ref === ref)!;
      return `${hit.state}; no event for ${hit.days.toFixed(1)} days before the period ended`;
    },
    records: (ref) => provRecord(hits.find((h) => h.ref === ref)!.entry),
    inTotal: false,
    hours,
    formula: FORMULA,
    inputs: [
      { key: "rates.manual_minutes", value: config.rates.manualMinutes },
      { key: "thresholds.stuck_after_hours", value: config.thresholds.stuckAfterHours },
    ],
    termName: "One manual follow-up per stuck order",
    breakdown: { stuck: hits.length, daysWithoutService: Math.round(days * 10) / 10 },
    days,
    recommendation: "Give each stuck order an owner and a next step. The days are measured " +
      "to the end of the export; the hours are one follow-up per order, not per day.",
    fix: "close the order or record the next step before the threshold",
    mechanism: "an order with a later event, an open task or a declared pause is not in this list",
  });
}

export function chargesR06(
  orders: readonly CorrelatedOrder[],
  config: ImpactConfig,
  context?: RuleContext,
): OrderCharge[] {
  const each = config.rates.manualMinutes / 60;
  return scan(orders, config, context).map((h) => ({
    ruleId: R06_ID,
    orderRef: h.ref,
    hours: each,
  }));
}
