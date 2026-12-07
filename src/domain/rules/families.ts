// SPDX-License-Identifier: MIT
/**
 * The rule families of 0.5.4. Each finding is one pattern. On the demo, a pattern with no
 * planted case returns null; the tests build that case. Hours stay out of the order-to-activate
 * total so R01–R04 keep their labelled estimate.
 */

import type { CorrelatedOrder, Linked } from "../correlation.ts";
import {
  isTerminal,
  type Activity,
  type Finding,
  type ImpactConfig,
  type ProvisioningAttempt,
} from "../model.ts";
import type { OrderCharge } from "../totals.ts";
import { activationSettings, activitiesOf, buildFinding, ms, periodEnd } from "./build.ts";
import type { RuleContext } from "./index.ts";

export const R10_ID = "R10";
export const R10_TITLE = "Activation with no service order";
export const R10_VERSION = "R10@1";

export const R11_ID = "R11";
export const R11_TITLE = "Success only after several attempts";
export const R11_VERSION = "R11@1";

export const R12_ID = "R12";
export const R12_TITLE = "Order and service order disagree";
export const R12_VERSION = "R12@1";

export const R13_ID = "R13";
export const R13_TITLE = "Cancelled order with later activity";
export const R13_VERSION = "R13@1";

export const R14_ID = "R14";
export const R14_TITLE = "Only part of the order was activated";
export const R14_VERSION = "R14@1";

export const R15_ID = "R15";
export const R15_TITLE = "Retry storm";
export const R15_VERSION = "R15@1";

export const R16_ID = "R16";
export const R16_TITLE = "Human task past its due time";
export const R16_VERSION = "R16@1";

export const R17_ID = "R17";
export const R17_TITLE = "Open human task with nobody assigned";
export const R17_VERSION = "R17@1";

export const R18_ID = "R18";
export const R18_TITLE = "The same task repeated in one process";
export const R18_VERSION = "R18@1";

export const R19_ID = "R19";
export const R19_TITLE = "Work handed back and forth";
export const R19_VERSION = "R19@1";

export const R20_ID = "R20";
export const R20_TITLE = "Fallout task opened again";
export const R20_VERSION = "R20@1";

const NONE: OrderCharge[] = [];
export const chargesNone = (): OrderCharge[] => NONE;

function activations(entry: CorrelatedOrder): Linked<ProvisioningAttempt>[] {
  return entry.attempts.filter((a) =>
    a.item.operation === undefined || a.item.operation === "activate"
  );
}

/** R10. An attempt that names no service order. The demo's weak links are this cohort. */
export function detectR10(orders: readonly CorrelatedOrder[], config: ImpactConfig): Finding | null {
  const hits = orders.filter((e) => e.attempts.some((a) => a.item.soRef === null));
  if (hits.length === 0) return null;
  const hours = hits.length * config.rates.investigationMinutes / 60;
  return buildFinding({
    id: R10_ID,
    version: R10_VERSION,
    title: R10_TITLE,
    plain: "An activation attempt names no service order, so the only way to place it is by " +
      "the terminal serial. The same orders are the traceability finding; these hours are not " +
      "added again.",
    where: "PROV",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => "activation attempt with no service order",
    inTotal: false,
    hours,
    formula: "hours = orders × investigation_minutes / 60; not added to the total",
    inputs: [{ key: "rates.investigation_minutes", value: config.rates.investigationMinutes }],
    termName: "Looking up an activation that names no service order",
    recommendation: "Put the service order id on every activation attempt.",
    fix: "write the service order id on the attempt",
    mechanism: "an attempt that names a service order is not in this list",
  });
}

/** R11. Hidden retry work: the activation succeeded, but only after several attempts. */
export function detectR11(
  orders: readonly CorrelatedOrder[],
  config: ImpactConfig,
): Finding | null {
  const min = activationSettings(config).minAttempts;
  const hits = orders.flatMap((entry) => {
    const list = activations(entry);
    if (list.length < min || !list.some((a) => a.item.state === "succeeded")) return [];
    return [{ entry, extra: list.length - 1 }];
  });
  if (hits.length === 0) return null;
  const extra = hits.reduce((sum, h) => sum + h.extra, 0);
  return buildFinding({
    id: R11_ID,
    version: R11_VERSION,
    title: R11_TITLE,
    plain: "The service did switch on, but only after more than one attempt. The extra " +
      "attempts are work that a single success hides.",
    where: "PROV",
    refs: hits.map((h) => h.entry.order.orderRef),
    population: orders.length,
    note: (ref) => {
      const hit = hits.find((h) => h.entry.order.orderRef === ref)!;
      return `${hit.extra + 1} attempts, the last one succeeded`;
    },
    inTotal: false,
    hours: extra * config.rates.manualMinutes / 60,
    formula: "hours = extra attempts × manual_minutes / 60; not added to the total",
    inputs: [{ key: "rates.manual_minutes", value: config.rates.manualMinutes }],
    termName: "Manual work hidden in the attempts before the success",
    observed: extra,
    breakdown: { extraAttempts: extra, minAttempts: min },
    recommendation: "Count the failed attempts, not only the final success, when you size the fix.",
    fix: "make the first attempt succeed, or retry it automatically",
    mechanism: "an order whose first attempt succeeded is not in this list",
  });
}

const OPEN = new Set(["SUBMITTED", "VALIDATED", "DECOMPOSED", "SCHEDULED", "INSTALLED", "PROVISIONING", "HELD", "PARTIAL", "CANCELLING", "DRAFT"]);

/** R12. The order is finished and a service order is not, or the order is active while a service order failed. */
export function detectR12(
  orders: readonly CorrelatedOrder[],
  config: ImpactConfig,
  context?: RuleContext,
): Finding | null {
  const end = periodEnd(orders, context);
  const threshold = config.thresholds.stuckAfterHours * 3_600_000;
  const hits: { ref: string; kind: "in_progress" | "failed_leftover" }[] = [];
  for (const entry of orders) {
    if (!isTerminal(entry.order.state)) continue;
    let kind: "in_progress" | "failed_leftover" | null = null;
    for (const so of entry.serviceOrders) {
      if (OPEN.has(so.item.state)) {
        const age = end - ms(so.item.createdAt);
        if (!Number.isNaN(age) && age > threshold) kind = "in_progress";
      } else if (entry.order.state === "ACTIVE" && so.item.state === "FAILED") {
        kind = kind ?? "failed_leftover";
      }
    }
    if (kind) hits.push({ ref: entry.order.orderRef, kind });
  }
  if (hits.length === 0) return null;
  return buildFinding({
    id: R12_ID,
    version: R12_VERSION,
    title: R12_TITLE,
    plain: "The order says it is finished, and a service order under it does not: it is still " +
      "open, or it failed and was left that way.",
    where: "OMS",
    refs: hits.map((h) => h.ref),
    population: orders.length,
    note: (ref) => hits.find((h) => h.ref === ref)!.kind === "in_progress"
      ? "order finished, a service order still open"
      : "order active, a service order failed",
    inTotal: false,
    hours: 0,
    formula: "orders whose finished state disagrees with a service order; no hours",
    inputs: [{ key: "thresholds.stuck_after_hours", value: config.thresholds.stuckAfterHours }],
    termName: "Orders whose layers disagree",
    breakdown: {
      inProgress: hits.filter((h) => h.kind === "in_progress").length,
      failedLeftover: hits.filter((h) => h.kind === "failed_leftover").length,
    },
    recommendation: "Close or cancel the service order that the finished order left behind.",
    fix: "keep the order state and its service orders in agreement",
    mechanism: "a service order still inside the threshold is not called stuck yet",
  });
}

/** R13. The order was cancelled and a service order or an activation was recorded after that. */
export function detectR13(orders: readonly CorrelatedOrder[]): Finding | null {
  const hits = orders.filter((entry) => {
    if (entry.order.state !== "CANCELLED") return false;
    const cancelledAt = entry.processes
      .map((p) => ms(p.item.endedAt))
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => a - b)[0];
    if (cancelledAt === undefined) return false;
    const laterSo = entry.serviceOrders.some((s) => ms(s.item.createdAt) > cancelledAt);
    const laterAttempt = entry.attempts.some((a) => ms(a.item.startedAt) > cancelledAt);
    return laterSo || laterAttempt;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R13_ID,
    version: R13_VERSION,
    title: R13_TITLE,
    plain: "The order was cancelled and a service order or an activation was recorded afterwards.",
    where: "OMS",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => "activity after the cancellation",
    inTotal: false,
    hours: 0,
    formula: "cancelled orders with a later service order or activation; no hours",
    termName: "Cancelled orders that kept moving",
    recommendation: "Stop the service order and the activation when the order is cancelled.",
    fix: "cancel the downstream work in the same step as the order",
    mechanism: "a cancellation with nothing after it is not in this list",
  });
}

/** R14. Two items, and only one of them has a successful activation. */
export function detectR14(orders: readonly CorrelatedOrder[]): Finding | null {
  const hits = orders.filter((entry) => {
    const items = entry.order.itemRefs ?? [];
    if (items.length < 2) return false;
    const activated = new Set<string>();
    for (const so of entry.serviceOrders) {
      const refs = so.item.itemRefs?.length ? so.item.itemRefs : [so.item.productOrderItemRef];
      const ok = entry.attempts.some((a) =>
        a.item.soRef === so.item.soRef && a.item.state === "succeeded"
      );
      if (!ok) continue;
      for (const ref of refs) if (ref) activated.add(ref);
    }
    const known = items.filter((item) =>
      entry.serviceOrders.some((so) =>
        (so.item.itemRefs ?? [so.item.productOrderItemRef]).includes(item)
      )
    );
    return known.length >= 2 && activated.size > 0 && activated.size < known.length;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R14_ID,
    version: R14_VERSION,
    title: R14_TITLE,
    plain: "The order has more than one line, and only some of them were switched on.",
    where: "PROV",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => "one line activated, another not",
    inTotal: false,
    hours: 0,
    formula: "multi-line orders with a partial activation; no hours",
    termName: "Orders only partly activated",
    recommendation: "Finish the lines that did not activate, or cancel them on purpose.",
    fix: "activate every line, or record which lines were dropped",
    mechanism: "a single-line order cannot be partial",
  });
}

/** R15. Many attempts for one service order inside the retry window. */
export function detectR15(orders: readonly CorrelatedOrder[], config: ImpactConfig): Finding | null {
  const { stormAttempts } = activationSettings(config);
  const window = config.thresholds.retryWindowHours * 3_600_000;
  const hits = orders.filter((entry) => {
    const bySo = new Map<string, number[]>();
    for (const attempt of activations(entry)) {
      const key = attempt.item.soRef ?? entry.order.orderRef;
      const t = ms(attempt.item.startedAt);
      if (Number.isNaN(t)) continue;
      bySo.set(key, [...(bySo.get(key) ?? []), t]);
    }
    for (const times of bySo.values()) {
      const sorted = [...times].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++) {
        let n = 1;
        for (let j = i + 1; j < sorted.length && sorted[j] - sorted[i] <= window; j++) n++;
        if (n >= stormAttempts) return true;
      }
    }
    return false;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R15_ID,
    version: R15_VERSION,
    title: R15_TITLE,
    plain: "One service order was tried again and again inside the retry window.",
    where: "PROV",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => `${stormAttempts} or more attempts inside the retry window`,
    inTotal: false,
    hours: 0,
    formula: "orders with a retry storm; the attempts are counted, not priced here",
    termName: "Orders with a retry storm",
    breakdown: { stormAttempts },
    recommendation: "Stop retrying the same failure and hand it to a person after a few tries.",
    fix: "cap automatic retries inside the window",
    mechanism: `fewer than ${stormAttempts} attempts in the window is not a storm`,
  });
}

function openHuman(entry: CorrelatedOrder): Activity[] {
  return activitiesOf(entry).filter((a) => a.actor === "human" && a.endedAt === null);
}

/** R16. An open human task whose due time is before the end of the period. */
export function detectR16(
  orders: readonly CorrelatedOrder[],
  _config: ImpactConfig,
  context?: RuleContext,
): Finding | null {
  const end = periodEnd(orders, context);
  const hits = orders.filter((entry) =>
    openHuman(entry).some((a) => {
      const due = ms(a.dueAt);
      return !Number.isNaN(due) && due < end;
    })
  );
  if (hits.length === 0) return null;
  return buildFinding({
    id: R16_ID,
    version: R16_VERSION,
    title: R16_TITLE,
    plain: "A person was given a task and its due time passed with the task still open.",
    where: "BPM",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => "open human task past its due time",
    inTotal: false,
    hours: 0,
    formula: "open human tasks past due; days are the lateness, not hours of the total",
    termName: "Tasks past their due time",
    recommendation: "Assign the late task or close it. A task with no due time is not in this list.",
    fix: "finish the human task before its due time",
    mechanism: "only an open human task with a due time in the past",
  });
}

/** R17. An open human task with no assignee and no candidate group. */
export function detectR17(orders: readonly CorrelatedOrder[]): Finding | null {
  const hits = orders.filter((entry) =>
    openHuman(entry).some((a) => !a.assignee && !a.candidateGroup)
  );
  if (hits.length === 0) return null;
  return buildFinding({
    id: R17_ID,
    version: R17_VERSION,
    title: R17_TITLE,
    plain: "A task for a person is still open and names neither a person nor a team.",
    where: "BPM",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => "open human task, no assignee and no team",
    inTotal: false,
    hours: 0,
    formula: "open human tasks with no assignee and no team; no hours",
    termName: "Unassigned open tasks",
    recommendation: "Give the task a person or a team. An open task that names either is not here.",
    fix: "set an assignee or a candidate group when the task is created",
    mechanism: "a finished task, or one that names someone, is not in this list",
  });
}

/** R18. The same task name created several times in one process. */
export function detectR18(orders: readonly CorrelatedOrder[], config: ImpactConfig): Finding | null {
  const min = activationSettings(config).reworkRepeats;
  const hits = orders.filter((entry) => {
    const counts = new Map<string, number>();
    for (const process of entry.processes) {
      counts.clear();
      for (const activity of process.item.activities ?? []) {
        counts.set(activity.name, (counts.get(activity.name) ?? 0) + 1);
      }
      if ([...counts.values()].some((n) => n >= min)) return true;
    }
    return false;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R18_ID,
    version: R18_VERSION,
    title: R18_TITLE,
    plain: "The same task was created again and again inside one process.",
    where: "BPM",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => `the same task ${min} or more times in one process`,
    inTotal: false,
    hours: 0,
    formula: "processes that repeat one task; no hours",
    termName: "Processes with a repeated task",
    breakdown: { reworkRepeats: min },
    recommendation: "Find why the task is recreated instead of finished.",
    fix: "finish the task instead of creating it again",
    mechanism: `fewer than ${min} of the same task is not a loop`,
  });
}

/** R19. The assignee or the team changes back and forth. */
export function detectR19(orders: readonly CorrelatedOrder[], config: ImpactConfig): Finding | null {
  const min = activationSettings(config).pingPongHandoffs;
  const owner = (a: Activity) => a.assignee ?? a.candidateGroup ?? "";
  const hits = orders.filter((entry) => {
    const seq = activitiesOf(entry)
      .slice()
      .sort((a, b) => a.sequence - b.sequence || a.startedAt.localeCompare(b.startedAt));
    let changes = 0;
    let prev = "";
    for (const activity of seq) {
      const who = owner(activity);
      if (!who) continue;
      if (prev && who !== prev) changes++;
      prev = who;
    }
    return changes >= min;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R19_ID,
    version: R19_VERSION,
    title: R19_TITLE,
    plain: "The work moved between people or teams many times on the same order.",
    where: "BPM",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => `${min} or more handoffs`,
    inTotal: false,
    hours: 0,
    formula: "orders whose assignee or team changes this many times; no hours",
    termName: "Orders handed back and forth",
    breakdown: { handoffs: min },
    recommendation: "Keep the order with one team until it is done.",
    fix: "stop reassigning the same order",
    mechanism: `fewer than ${min} handoffs is not ping-pong`,
  });
}

/** R20. The fallout task was opened again on the same order. */
export function detectR20(orders: readonly CorrelatedOrder[], config: ImpactConfig): Finding | null {
  const { falloutRepeats, falloutTasks } = activationSettings(config);
  const names = new Set(falloutTasks);
  const hits = orders.filter((entry) => {
    const n = activitiesOf(entry).filter((a) => names.has(a.name)).length;
    return n >= falloutRepeats;
  });
  if (hits.length === 0) return null;
  return buildFinding({
    id: R20_ID,
    version: R20_VERSION,
    title: R20_TITLE,
    plain: "The fallout task was opened more than once for the same order.",
    where: "BPM",
    refs: hits.map((h) => h.order.orderRef),
    population: orders.length,
    note: () => `fallout task opened ${falloutRepeats} or more times`,
    inTotal: false,
    hours: 0,
    formula: "orders whose fallout task is reopened; no hours",
    termName: "Orders with re-entrant fallout",
    breakdown: { falloutRepeats },
    recommendation: "Fix the cause the first time the fallout task opens.",
    fix: "do not open the same fallout task again",
    mechanism: "one fallout task is not re-entrant",
  });
}
