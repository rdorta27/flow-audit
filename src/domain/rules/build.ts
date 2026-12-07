// SPDX-License-Identifier: MIT
/** Shared shape for a finding. Rules stay specific; this only fills the contract. */

import type { CorrelatedOrder } from "../correlation.ts";
import {
  type Cost,
  EVIDENCE_SAMPLE_MAX,
  type EvidenceRef,
  type Finding,
  type FindingStatus,
  type ImpactConfig,
  orderRefsOf,
  type RecordRef,
} from "../model.ts";
import type { RuleContext } from "./index.ts";
import { severityFor } from "./severity.ts";

export function ms(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  const n = Date.parse(value);
  return Number.isNaN(n) ? Number.NaN : n;
}

/** The end of the audited period: the mapping's end, else the newest order intake. Never the wall clock. */
export function periodEnd(orders: readonly CorrelatedOrder[], context?: RuleContext): number {
  const declared = context?.period?.end ? Date.parse(context.period.end) : Number.NaN;
  if (!Number.isNaN(declared)) return declared;
  let end = 0;
  for (const entry of orders) {
    const t = ms(entry.order.submittedAt);
    if (!Number.isNaN(t) && t > end) end = t;
  }
  return end;
}

export function periodStart(orders: readonly CorrelatedOrder[], context?: RuleContext): number {
  const declared = context?.period?.start ? Date.parse(context.period.start) : Number.NaN;
  if (!Number.isNaN(declared)) return declared;
  let start = Number.POSITIVE_INFINITY;
  for (const entry of orders) {
    const t = ms(entry.order.submittedAt);
    if (!Number.isNaN(t) && t < start) start = t;
  }
  return start === Number.POSITIVE_INFINITY ? 0 : start;
}

function blankInput(key: string, value: number): Cost["inputs"][number] {
  return { key, value, source: null, owner: null, date: null };
}

export interface BuiltFinding {
  id: string;
  version: string;
  title: string;
  plain: string;
  where: string;
  status?: FindingStatus;
  /** Affected order refs. The sample is the first ones after sorting. */
  refs: readonly string[];
  population: number;
  note?: (ref: string) => string;
  records?: (ref: string) => RecordRef[];
  eventIds?: (ref: string) => string[];
  inTotal: boolean;
  hours: number;
  formula: string;
  inputs?: { key: string; value: number }[];
  termName: string;
  /** The count the term multiplies. Defaults to the number of orders. */
  observed?: number | null;
  breakdown?: Record<string, number>;
  recommendation: string;
  fix: string;
  mechanism: string;
  /** Days listed apart from the hours. Null when the finding has none. */
  days?: number | null;
  unmeasured?: Cost["unmeasured"];
  evidenceLevel?: Finding["evidenceLevel"];
  confidence?: Finding["confidence"];
}

/** A finding whose hours are an estimate from a rate, or zero when the finding counts only. */
export function buildFinding(p: BuiltFinding): Finding {
  const refs = [...new Set(p.refs)].sort();
  const evidence: EvidenceRef[] = refs.map((ref) => ({
    orderRef: ref,
    eventIds: p.eventIds?.(ref) ?? [],
    records: p.records?.(ref) ?? [],
    ...(p.note ? { note: p.note(ref) } : {}),
  }));
  const affected = refs.length;
  const share = p.population > 0 ? affected / p.population : 0;
  const hours = p.hours;
  const inputs = (p.inputs ?? []).map((i) => blankInput(i.key, i.value));
  return {
    id: p.id,
    ruleVersion: p.version,
    title: p.title,
    plainSummary: p.plain,
    where: p.where,
    severity: severityFor(share, hours),
    status: p.status ?? "detected",
    affectedOrders: affected,
    shareOfOrders: share,
    evidenceLevel: p.evidenceLevel ?? "strong",
    evidence: evidence.slice(0, EVIDENCE_SAMPLE_MAX),
    evidenceTotal: evidence.length,
    affectedOrderRefs: orderRefsOf(evidence),
    confidence: p.confidence ?? { level: "confirmed", inferredLinkShare: 0 },
    inTotal: p.inTotal,
    ...(p.breakdown ? { breakdown: p.breakdown } : {}),
    cost: {
      kind: p.days != null ? "accumulated_to_period_end" : "recurring",
      periodDays: p.days ?? null,
      normalisation: null,
      hoursMonth: hours,
      hoursLow: hours,
      hoursHigh: hours,
      formula: p.formula,
      inputs,
      terms: [{
        name: p.termName,
        hours,
        basis: hours === 0 ? "measured" : "rate_assumption",
        observed: p.observed === undefined ? affected : p.observed,
        inputKeys: (p.inputs ?? []).map((i) => i.key),
      }],
      unmeasured: p.unmeasured ?? [],
    },
    scenario: {
      fix: p.fix,
      mechanism: p.mechanism,
      fixedOrders: affected,
      ordersAfter: 0,
      hoursAfter: 0,
      kind: "projection",
    },
    recommendation: p.recommendation,
  };
}

export function provRecord(entry: CorrelatedOrder): RecordRef[] {
  const refs: RecordRef[] = [];
  const order = entry.order.provenance;
  if (order) refs.push({ system: "OMS", externalId: order.externalId, endpoint: order.endpoint });
  return refs;
}

/** Activities of every process on the order. */
export function activitiesOf(entry: CorrelatedOrder) {
  return entry.processes.flatMap((p) => p.item.activities ?? []);
}

export function activationSettings(config: ImpactConfig) {
  const a = config.rules?.activation;
  return {
    minAttempts: a?.minAttempts ?? 2,
    stormAttempts: a?.stormAttempts ?? 5,
    reworkRepeats: a?.reworkRepeats ?? 3,
    pingPongHandoffs: a?.pingPongHandoffs ?? 4,
    falloutRepeats: a?.falloutRepeats ?? 2,
    falloutTasks: a?.falloutTasks ?? ["fallout_review"],
  };
}
