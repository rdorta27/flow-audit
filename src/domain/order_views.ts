// SPDX-License-Identifier: MIT
/** One row per order a finding names, for the report's lookup (M4-08). */

import type { CorrelatedOrder } from "./correlation.ts";
import type { Finding, OrderView, SystemId } from "./model.ts";

function push(
  out: OrderView["records"],
  system: SystemId,
  externalId: string | undefined,
) {
  if (!externalId || out.some((r) => r.system === system && r.externalId === externalId)) return;
  if (out.length < 8) out.push({ system, externalId });
}

/** Orders that appear in a finding, with the finding titles and a few record ids. */
export function orderViewsOf(
  orders: readonly CorrelatedOrder[],
  findings: readonly Finding[],
): OrderView[] {
  const byOrder = new Map(orders.map((entry) => [entry.order.orderRef, entry]));
  const views = new Map<string, OrderView>();
  for (const finding of findings) {
    for (const ref of finding.affectedOrderRefs) {
      const entry = byOrder.get(ref);
      if (!entry) continue;
      let view = views.get(ref);
      if (!view) {
        const records: OrderView["records"] = [];
        push(records, "OMS", entry.order.provenance?.externalId ?? entry.order.orderRef);
        for (const so of entry.serviceOrders) push(records, "OMS", so.item.soRef);
        for (const process of entry.processes) push(records, "BPM", process.item.processId);
        for (const attempt of entry.attempts) push(records, "PROV", attempt.item.attemptId);
        for (const charge of entry.charges) push(records, "BILL", charge.chargeRef);
        view = {
          orderRef: ref,
          state: entry.order.state,
          findings: [],
          titles: [],
          records,
        };
        views.set(ref, view);
      }
      if (!view.findings.includes(finding.id)) {
        view.findings.push(finding.id);
        view.titles.push(finding.title);
      }
    }
  }
  return [...views.values()].sort((a, b) => a.orderRef.localeCompare(b.orderRef));
}
