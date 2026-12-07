// SPDX-License-Identifier: MIT
import { mapActivation, mapProductOrder, mapServiceOrder } from "../adapters/ingest/tmf_mapping.ts";
import { bpmWarnings } from "../domain/bpm_warnings.ts";
import { correlate, type CorrelationResult, summarizeLinks } from "../domain/correlation.ts";
import {
  buildAssumptions,
  buildSensitivity,
  configAt,
  fillInputs,
  type RatePick,
} from "../domain/assumptions.ts";
import { journeysWithSegments, stageTimes } from "../domain/segments.ts";
import { buildStory } from "../domain/story.ts";
import { computeTotals, type OrderCharge } from "../domain/totals.ts";
import {
  type AuditReport,
  type Catalog,
  type Finding,
  type ImpactConfig,
  type OrderJourney,
  type ReportPeriod,
  type ReportScaling,
  type ReportSource,
  type ReportSystem,
  type RuleOutcome,
  SCHEMA_VERSION,
  type SystemId,
} from "../domain/model.ts";
import { type RuleContext, RULES } from "../domain/rules/index.ts";
import {
  type ActivationChecks,
  assessQuality,
  type NotEvaluable,
  notEvaluableRules,
  type QualityReport,
  type QualityThresholds,
  rangeOf,
  type ReaderFacts,
  RULE_SYSTEMS,
  type SystemFacts,
} from "../domain/quality.ts";
import type {
  BillingCharge,
  Order,
  ProcessInstance,
  ProvisioningAttempt,
  ServiceOrder,
} from "../domain/model.ts";
import { bundleWarning } from "../domain/bundles.ts";
import { orderViewsOf } from "../domain/order_views.ts";
import { samplingNote } from "../domain/sampling.ts";
import type { Clock } from "../ports/clock.ts";
import type { EvidenceSource, RawRecord } from "../ports/evidence_source.ts";

import { ENGINE_VERSION } from "../version.ts";

/** How many orders the report draws as journeys. */
export const REPORT_JOURNEYS_MAX = 3;

/**
 * The order the report draws first when the evidence contains it (D-07). The site tells
 * this order; picking the one with the most findings draws a different one on a tie.
 */
export const EXAMPLE_ORDER_REF = "ORD-1005";

/**
 * The orders the report draws. The example comes first when it is in the evidence and a
 * finding charges it or lists it; the rest are the orders that carry the most findings.
 */
export function selectJourneyRefs(
  findings: readonly Finding[],
  charges: readonly OrderCharge[],
  known: readonly string[],
): string[] {
  const present = new Set(known);
  const refs = [...new Set(findings.flatMap((f) => f.evidence.map((e) => e.orderRef)))]
    .filter((ref) => present.has(ref));
  const carried = (ref: string) =>
    findings.filter((f) => f.evidence.some((e) => e.orderRef === ref)).length;
  const ranked = refs.map((ref, i) => ({ ref, i, n: carried(ref) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.ref);
  const charged = new Set(charges.map((c) => c.orderRef));
  const listed = ranked.includes(EXAMPLE_ORDER_REF) || charged.has(EXAMPLE_ORDER_REF);
  const example = present.has(EXAMPLE_ORDER_REF) && listed ? EXAMPLE_ORDER_REF : undefined;
  const rest = ranked.filter((ref) => ref !== example);
  return [example, ...rest].filter((ref): ref is string => ref !== undefined)
    .slice(0, REPORT_JOURNEYS_MAX);
}

export interface AuditOptions {
  /** Directory with the exports; reserved for the file sources (M5-02). */
  dataset?: string;
}

/** How a source's records become the canonical model; the TMF mappers when absent. */
export interface RecordMappers {
  order(record: RawRecord): Order;
  serviceOrder(record: RawRecord): ServiceOrder;
  attempt(record: RawRecord): ProvisioningAttempt;
  process?(record: RawRecord): ProcessInstance;
  charge?(record: RawRecord): BillingCharge;
}

/**
 * The sources the audit reads: product orders, service orders and activations (TMF622, TMF641
 * and TMF640 over HTTP, or the files of M5-02), and, only from files, the work orders, the
 * processes and the catalog.
 */
export interface AuditSources {
  productOrders: EvidenceSource;
  serviceOrders: EvidenceSource;
  activations: EvidenceSource;
  workOrders?: EvidenceSource;
  processes?: EvidenceSource;
  catalog?: EvidenceSource;
  /** Billing export (M1-06). Absent for the TMF stub. */
  billing?: EvidenceSource;
  mappers?: RecordMappers;
  /** The audited period and the gate's thresholds, from the mapping (M5-08, M5-10). */
  period?: { start: string; end: string };
  quality?: Partial<QualityThresholds>;
  /** The repeats the readers dropped; call after reading. Absent for the TMF sources. */
  readerFacts?: () => Promise<ReaderFacts[]>;
}

/** Asks for the data-quality gate (M5-10); without it no gate runs. */
export interface GateOptions {
  /** Run the rules even when the gate fails; the answer then says it was forced. */
  force?: boolean;
}

export interface AuditDeps {
  sources?: AuditSources;
  /** The impact rates and thresholds; the caller reads them from `config.json`. */
  config?: ImpactConfig;
  clock: Clock;
  gate?: GateOptions;
  /** Progress lines for the caller to show; the application layer prints nothing itself. */
  onProgress?: (message: string) => void;
}

export interface AuditResult {
  /** The in-memory `findings/1` report (written to disk by M4-02). */
  report: AuditReport;
  findings: Finding[];
  /** What each rule charges to each order (all of them, not the evidence sample). */
  charges: OrderCharge[];
  /** The journeys the report draws (see `REPORT_JOURNEYS_MAX`), not every order. */
  journeys: OrderJourney[];
  /** The gate's answer; absent when no gate was asked for. */
  quality?: QualityReport;
  /** The full correlation: every order with its linked records. */
  correlation: CorrelationResult;
  /** Lines for a person to read before trusting the numbers (M2-10); empty when none. */
  warnings: string[];
  /** The records as the sources served them, for callers that show the proof. */
  records: {
    productOrders: RawRecord[];
    serviceOrders: RawRecord[];
    activations: RawRecord[];
    /** Empty when the source does not carry them (the TMF stub). */
    workOrders: RawRecord[];
    processes: RawRecord[];
    catalog: RawRecord[];
    /** Empty when billing was not read. */
    charges: RawRecord[];
  };
}

/** The data failed the gate and `force` was not set (exit code 3). */
export class QualityGateError extends Error {
  constructor(readonly quality: QualityReport) {
    super(`the data failed the quality gate: ${quality.failures.length} problem(s)`);
    this.name = "QualityGateError";
  }
}

export class NoEvidenceSourceError extends Error {
  constructor() {
    super(
      "no evidence source configured. Pass --dataset <dir> (the exports) or " +
        "--source stub (the simulated TMF stub, see `deno task stub`).",
    );
    this.name = "NoEvidenceSourceError";
  }
}

async function collect(source: EvidenceSource): Promise<RawRecord[]> {
  const rows: RawRecord[] = [];
  for await (const row of source.read()) rows.push(row);
  return rows;
}

/** The catalog the file source served as records (`kind` offer or spec); undefined with none. */
function catalogOf(records: readonly RawRecord[]): Catalog | undefined {
  if (records.length === 0) return undefined;
  const parts = (kind: string) =>
    records.filter((r) => r.value.kind === kind).map((r) => {
      const { kind: _kind, id: _id, ...body } = r.value;
      return body;
    });
  return { offers: parts("offer"), specs: parts("spec") } as unknown as Catalog;
}

/** JSON with sorted keys, so the same data always gives the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function withoutRawText(value: RawRecord["value"]): RawRecord["value"] {
  return Object.fromEntries(Object.entries(value).filter(([k]) => !k.endsWith("_raw"))) as never;
}

async function describeSource(source: EvidenceSource, rows: RawRecord[]): Promise<ReportSource> {
  const first = rows[0];
  const endpoint = first?.provenance.endpoint ?? source.name;
  return {
    system: first?.system ?? "OMS",
    name: source.name,
    kind: /^https?:\/\//.test(endpoint) ? "tmf-api" : "file",
    endpoint,
    simulated: first?.provenance.simulated ?? false,
    evidenceKind: first?.provenance.kind ?? "snapshot",
    records: rows.length,
    rowsRead: rows.length,
    rowsDiscarded: 0,
    // The records only: the time they were read changes on every run and must not.
    // `<field>_raw` is the text of a timestamp as the file wrote it: not part of the data's identity.
    sha256: await sha256(canonical(rows.map((r) => withoutRawText(r.value)))),
  };
}

const SYSTEM_INFO: Record<
  SystemId,
  { name: string; role: string; cannotObserve: string[]; cannotObserveHistory: string[] }
> = {
  CAT: {
    name: "Product catalog",
    role: "lists what is sold and the technical data needed to switch it on",
    cannotObserve: ["not read in this run: no catalog source is wired yet"],
    cannotObserveHistory: [
      "which version of an offer applied to an order: the catalog holds validity dates only",
    ],
  },
  OMS: {
    name: "Order manager",
    role: "receives the order and splits it into service orders",
    cannotObserve: ["when each state change happened: the source is a snapshot, not a history"],
    cannotObserveHistory: [
      "when each state change happened: a row holds the current state and its creation time",
    ],
  },
  BPM: {
    name: "Process orchestrator",
    role: "runs the tasks in order and hands some to people",
    cannotObserve: ["not read in this run: no process source is wired yet"],
    cannotObserveHistory: [],
  },
  PROV: {
    name: "Activation system",
    role: "switches the service on in the network; can fail and retry",
    cannotObserve: ["when each attempt changed state: the source is a snapshot, not a history"],
    cannotObserveHistory: [],
  },
  BILL: {
    name: "Billing",
    role: "records when a charge started, and credits; it does not hold amounts",
    cannotObserve: ["not read in this run: no billing export was provided"],
    cannotObserveHistory: ["the amount of a charge: this audit does not read money"],
  },
};
const SYSTEM_ORDER: SystemId[] = ["CAT", "OMS", "BPM", "PROV", "BILL"];

interface Prepared {
  sources: AuditSources;
  config: ImpactConfig;
  rawOrders: RawRecord[];
  rawServices: RawRecord[];
  rawAttempts: RawRecord[];
  rawWorkOrders: RawRecord[];
  rawProcesses: RawRecord[];
  rawCatalog: RawRecord[];
  rawCharges: RawRecord[];
  correlation: CorrelationResult;
  quality?: QualityReport;
  period: ReportPeriod;
  warnings: string[];
}

/** The consistency tests of the activation attempts against their service orders (M6-02). */
function activationChecks(c: CorrelationResult): ActivationChecks {
  const out: ActivationChecks = {
    settledServiceOrders: 0,
    withoutAttempt: 0,
    placedAttempts: 0,
    beforeServiceOrder: 0,
  };
  for (const entry of c.orders) {
    const created = new Map(entry.serviceOrders.map((l) => [l.item.soRef, l.item]));
    const withAttempt = new Set(entry.attempts.map((a) => a.link.toId));
    for (const { item: so } of entry.serviceOrders) {
      if (so.state !== "ACTIVE" && so.state !== "FAILED") continue;
      out.settledServiceOrders++;
      if (!withAttempt.has(so.soRef)) out.withoutAttempt++;
    }
    for (const { item: attempt, link } of entry.attempts) {
      const so = created.get(link.toId ?? "");
      if (!so) continue;
      out.placedAttempts++;
      if (Date.parse(attempt.startedAt) < Date.parse(so.createdAt)) out.beforeServiceOrder++;
    }
  }
  return out;
}

/** Facts per system for the gate, from the mapped records and what the readers dropped. */
async function gateFacts(
  p: Pick<Prepared, "sources" | "correlation" | "rawOrders" | "rawServices" | "rawAttempts"> & {
    rawProcesses: RawRecord[];
    rawCatalog: RawRecord[];
    rawCharges: RawRecord[];
    mapped: { orders: Order[]; serviceOrders: ServiceOrder[]; processes: ProcessInstance[] };
    attempts: ProvisioningAttempt[];
    charges: BillingCharge[];
  },
): Promise<SystemFacts[]> {
  const { sources, correlation: c, mapped } = p;
  const reader = new Map((await sources.readerFacts?.())?.map((r) => [r.system, r]));
  const unknown = (system: SystemId) => {
    const out: Record<string, number> = {};
    for (const u of c.unmapped) {
      if (u.system === system) out[u.state] = (out[u.state] ?? 0) + u.count;
    }
    return out;
  };
  const facts = (
    system: SystemId,
    name: string,
    rows: number,
    times: string[],
    children: number,
    orphans: number,
    statesRead: number,
  ): SystemFacts => ({
    system,
    label: name,
    rows,
    duplicateKeys: reader.get(system)?.duplicateKeys ?? 0,
    exactDuplicates: reader.get(system)?.exactDuplicates ?? 0,
    range: rangeOf(times),
    children,
    orphans,
    statesRead,
    unknownStates: unknown(system),
  });
  const list: SystemFacts[] = [
    facts(
      "OMS",
      sources.productOrders.name,
      p.rawOrders.length,
      [...mapped.orders.map((o) => o.submittedAt), ...mapped.serviceOrders.map((o) => o.createdAt)],
      mapped.serviceOrders.length,
      c.unresolved.serviceOrders.length,
      mapped.orders.length + mapped.serviceOrders.length,
    ),
  ];
  if (sources.processes) {
    list.push(facts(
      "BPM",
      sources.processes.name,
      p.rawProcesses.length,
      mapped.processes.map((x) => x.startedAt),
      mapped.processes.length,
      c.unresolved.processes.length,
      mapped.processes.length,
    ));
  }
  list.push(facts(
    "PROV",
    sources.activations.name,
    p.rawAttempts.length,
    p.attempts.map((a) => a.startedAt),
    p.attempts.length,
    c.unresolved.attempts.length,
    p.attempts.length,
  ));
  const prov = list.find((f) => f.system === "PROV")!;
  prov.activationChecks = activationChecks(c);
  if (sources.billing) {
    const placed = c.orders.reduce((sum, entry) => sum + entry.charges.length, 0);
    list.push(facts(
      "BILL",
      sources.billing.name,
      p.rawCharges.length,
      p.charges.map((charge) => charge.billedAt),
      p.charges.length,
      p.charges.length - placed,
      0,
    ));
  }
  if (sources.catalog) {
    list.push(facts("CAT", sources.catalog.name, p.rawCatalog.length, [], 0, 0, 0));
  }
  return list;
}

/** Removes the orders submitted outside the declared period and what hangs under them (M5-08). */
interface Mapped {
  orders: Order[];
  serviceOrders: ServiceOrder[];
  processes?: ProcessInstance[];
  attempts: ProvisioningAttempt[];
  charges?: BillingCharge[];
}

function withinPeriod(
  input: Mapped,
  period: { start: string; end: string },
): { input: Mapped; removed: ReportPeriod["removed"] } {
  const from = Date.parse(period.start);
  const to = Date.parse(period.end);
  const outside = new Set(
    input.orders.filter((o) => {
      const t = Date.parse(o.submittedAt);
      return !Number.isNaN(t) && (t < from || t > to);
    }).map((o) => o.orderRef),
  );
  const removed = { orders: 0, serviceOrders: 0, processes: 0, attempts: 0 };
  if (outside.size === 0) return { input, removed };
  const first = correlate(input);
  const gone = {
    so: new Set<ServiceOrder>(),
    process: new Set<ProcessInstance>(),
    attempt: new Set<ProvisioningAttempt>(),
  };
  for (const entry of first.orders) {
    if (!outside.has(entry.order.orderRef)) continue;
    entry.serviceOrders.forEach((l) => gone.so.add(l.item));
    entry.processes.forEach((l) => gone.process.add(l.item));
    entry.attempts.forEach((l) => gone.attempt.add(l.item));
  }
  // A service order that names a removed order but could not be placed goes with it.
  for (const so of input.serviceOrders) if (outside.has(so.orderRef)) gone.so.add(so);
  removed.orders = input.orders.filter((o) => outside.has(o.orderRef)).length;
  removed.serviceOrders = gone.so.size;
  removed.processes = gone.process.size;
  removed.attempts = gone.attempt.size;
  return {
    removed,
    input: {
      orders: input.orders.filter((o) => !outside.has(o.orderRef)),
      serviceOrders: input.serviceOrders.filter((s) => !gone.so.has(s)),
      processes: input.processes?.filter((p) => !gone.process.has(p)),
      attempts: input.attempts.filter((a) => !gone.attempt.has(a)),
      charges: input.charges?.filter((c) => {
        if (c.orderRef && outside.has(c.orderRef)) return false;
        if (!c.orderRef && c.soRef) {
          const parent = input.serviceOrders.find((s) => s.soRef === c.soRef);
          if (parent && outside.has(parent.orderRef)) return false;
        }
        return true;
      }),
    },
  };
}

/**
 * Reads the sources, maps them, correlates and, when asked, runs the data-quality gate.
 * Rules are not run here: `checkAudit` stops at this point and `runAudit` goes on.
 */
async function prepare(deps: AuditDeps): Promise<Prepared> {
  const { sources, config } = deps;
  if (!sources || !config) throw new NoEvidenceSourceError();
  const say = deps.onProgress ?? (() => {});

  say("reading product orders (TMF622)");
  const rawOrders = await collect(sources.productOrders);
  say(`reading service orders (TMF641); ${rawOrders.length} orders so far`);
  const rawServices = await collect(sources.serviceOrders);
  say(`reading activations (TMF640); ${rawServices.length} service orders so far`);
  const rawAttempts = await collect(sources.activations);

  const rawWorkOrders = sources.workOrders ? await collect(sources.workOrders) : [];
  const rawProcesses = sources.processes ? await collect(sources.processes) : [];
  const rawCatalog = sources.catalog ? await collect(sources.catalog) : [];
  const rawCharges = sources.billing ? await collect(sources.billing) : [];

  say("correlating");
  const map: RecordMappers = sources.mappers ?? {
    order: mapProductOrder,
    serviceOrder: mapServiceOrder,
    attempt: mapActivation,
  };
  const mapped = {
    orders: rawOrders.map(map.order),
    serviceOrders: rawServices.map(map.serviceOrder),
    processes: map.process ? rawProcesses.map(map.process) : undefined,
    attempts: rawAttempts.map(map.attempt),
    charges: map.charge ? rawCharges.map(map.charge) : [],
  };
  const kept = sources.period ? withinPeriod(mapped, sources.period) : undefined;
  const { orders, serviceOrders, processes, attempts, charges } = kept?.input ?? mapped;
  const correlation = correlate({ orders, serviceOrders, processes, attempts, charges });
  const warnings = bpmWarnings(processes ?? []);
  const bundles = bundleWarning(correlation.orders);
  if (bundles) warnings.push(bundles);
  for (const w of warnings) say(w);
  const submitted = orders.map((o) => o.submittedAt).filter((t) => !Number.isNaN(Date.parse(t)));
  const span = rangeOf(submitted);
  const period: ReportPeriod = {
    start: sources.period?.start ?? span?.start ?? "",
    end: sources.period?.end ?? span?.end ?? "",
    declared: sources.period !== undefined,
    removed: kept?.removed ?? { orders: 0, serviceOrders: 0, processes: 0, attempts: 0 },
  };
  if (kept && kept.removed.orders > 0) {
    const r = kept.removed;
    say(
      `period ${period.start} to ${period.end}: removed ${r.orders} orders, ` +
        `${r.serviceOrders} service orders, ${r.processes} processes and ${r.attempts} attempts outside it`,
    );
  }

  const prepared: Prepared = {
    sources,
    config,
    rawOrders,
    rawServices,
    rawAttempts,
    rawWorkOrders,
    rawProcesses,
    rawCatalog,
    rawCharges,
    correlation,
    period,
    warnings,
  };
  if (deps.gate) {
    say("checking the data quality");
    const facts = await gateFacts({
      ...prepared,
      mapped: { orders, serviceOrders, processes: processes ?? [] },
      attempts,
      charges: charges ?? [],
    });
    const quality = assessQuality(facts, {
      thresholds: sources.quality,
      period: sources.period,
    });
    quality.notEvaluable = notEvaluableRules(quality, RULES.map((r) => r.id));
    quality.forced = !quality.passed && deps.gate.force === true;
    quality.warnings.push(...warnings);
    prepared.quality = quality;
  }
  return prepared;
}

/** The per-month scaling and the numbers behind it (M5-08). Exposed; the hours are not rescaled. */
export function scalingOf(
  period: ReportPeriod,
  ordersInPeriod: number,
  ordersPerMonth: number,
): ReportScaling {
  const span = Date.parse(period.end) - Date.parse(period.start);
  const periodDays = Number.isNaN(span) ? 0 : Math.max(0, span) / 86_400_000;
  return {
    ordersInPeriod,
    ordersPerMonth,
    periodDays,
    observedOrdersPerMonth: periodDays > 0 ? ordersInPeriod * 30 / periodDays : ordersInPeriod,
    factor: ordersInPeriod > 0 ? ordersPerMonth / ordersInPeriod : 1,
    formula: "hours per month = hours in the audited period × orders_per_month / orders in the " +
      "period",
  };
}

/** Reads, maps and runs the gate, nothing more (`audit --check`). */
export async function checkAudit(deps: AuditDeps): Promise<{
  quality: QualityReport;
  correlation: CorrelationResult;
  records: AuditResult["records"];
}> {
  const p = await prepare({ ...deps, gate: deps.gate ?? {} });
  return { quality: p.quality!, correlation: p.correlation, records: recordsOf(p) };
}

function recordsOf(p: Prepared): AuditResult["records"] {
  return {
    productOrders: p.rawOrders,
    serviceOrders: p.rawServices,
    activations: p.rawAttempts,
    workOrders: p.rawWorkOrders,
    processes: p.rawProcesses,
    catalog: p.rawCatalog,
    charges: p.rawCharges,
  };
}

/**
 * The only entry point of the application: reads the three TMF sources, maps them to the
 * canonical model, correlates, runs every registered rule and returns the report in memory.
 * No format and no I/O beyond the injected sources and clock.
 */
export async function runAudit(
  _options: AuditOptions,
  deps: AuditDeps,
): Promise<AuditResult> {
  const prepared = await prepare(deps);
  const { sources, config, correlation, quality, period } = prepared;
  const { rawOrders, rawServices, rawAttempts, rawWorkOrders, rawProcesses, rawCatalog } = prepared;
  if (quality && !quality.passed && !quality.forced) throw new QualityGateError(quality);
  const say = deps.onProgress ?? (() => {});
  const skipped: NotEvaluable[] = quality?.notEvaluable ?? [];

  const context: RuleContext = {
    correlation,
    catalog: catalogOf(rawCatalog),
    period: sources.period,
    billingRead: sources.billing !== undefined,
  };
  const evaluate = (cfg: ImpactConfig, announce = false) => {
    const found: Finding[] = [];
    const charged: OrderCharge[] = [];
    const outcomes: RuleOutcome[] = [];
    for (const rule of RULES) {
      const skip = skipped.find((n) => n.rule === rule.id);
      if (skip) {
        if (announce) say(`skipping ${rule.version}: not evaluable`);
        outcomes.push({
          id: rule.id,
          title: rule.title,
          version: rule.version,
          outcome: "not_evaluable",
          reason: skip.reason,
        });
        continue;
      }
      if (announce) say(`running ${rule.version}`);
      const detected = rule.detect(correlation.orders, cfg, context);
      const list = detected == null ? [] : Array.isArray(detected) ? [...detected] : [detected];
      outcomes.push({
        id: rule.id,
        title: rule.title,
        version: rule.version,
        outcome: list.length > 0 ? "found" : "nothing_found",
        reason: null,
      });
      if (list.length > 0) {
        found.push(...list);
        charged.push(...rule.charges(correlation.orders, cfg, context));
      }
    }
    return { found, charged, outcomes };
  };
  const base = evaluate(config, true);
  const { found: findings, charged: charges, outcomes } = base;
  for (const f of findings) fillInputs(config, f);

  // Hours at the low and at the high end of every rate (M5-07). With plain numbers the three
  // runs are the same run, so it is skipped and the range equals the estimate.
  const assumptions = buildAssumptions(config, findings);
  const ranged = assumptions.some((a) => a.key.startsWith("rates.") && a.low !== a.high);
  const at = (pick: RatePick) => {
    if (!ranged) return base;
    return evaluate(configAt(config, () => pick));
  };
  const low = at("low");
  const high = at("high");
  for (const f of findings) {
    f.cost.hoursLow = low.found.find((x) => x.id === f.id)?.cost.hoursMonth ?? f.cost.hoursMonth;
    f.cost.hoursHigh = high.found.find((x) => x.id === f.id)?.cost.hoursMonth ?? f.cost.hoursMonth;
  }
  const netAt = (cfg: ImpactConfig) => {
    const r = evaluate(cfg);
    return computeTotals(r.found, r.charged).net.hours;
  };
  const sensitivity = ranged ? buildSensitivity(config, assumptions, netAt) : [];

  // A source that served nothing cannot name its system; take it from the reader's role.
  const described: [EvidenceSource, RawRecord[], SystemId][] = [
    [sources.productOrders, rawOrders, "OMS"],
    [sources.serviceOrders, rawServices, "OMS"],
    [sources.activations, rawAttempts, "PROV"],
  ];
  if (sources.workOrders) described.push([sources.workOrders, rawWorkOrders, "OMS"]);
  if (sources.processes) described.push([sources.processes, rawProcesses, "BPM"]);
  if (sources.billing) described.push([sources.billing, prepared.rawCharges, "BILL"]);
  if (sources.catalog) described.push([sources.catalog, rawCatalog, "CAT"]);
  const reportSources = await Promise.all(described.map(([s, rows]) => describeSource(s, rows)));
  described.forEach(([, , system], index) => reportSources[index].system = system);

  const touched = (system: SystemId) =>
    findings.filter((f) => f.evidence.some((e) => e.records.some((r) => r.system === system)))
      .map((f) => f.id);
  const total = correlation.orders.length;
  const withAttempts = correlation.orders.filter((e) => e.attempts.length > 0).length;
  const systems: ReportSystem[] = SYSTEM_ORDER.map((system, index) => {
    const mine = reportSources.filter((s) => s.system === system);
    const read = mine.length > 0;
    return {
      system,
      ...{ name: SYSTEM_INFO[system].name, role: SYSTEM_INFO[system].role },
      position: index + 1,
      read,
      sourceKind: read ? mine[0].kind : null,
      records: mine.reduce((sum, s) => sum + s.records, 0),
      coverage: !read || total === 0 ? null : system === "PROV" ? withAttempts / total : 1,
      cannotObserve: read && mine[0].evidenceKind === "history"
        ? SYSTEM_INFO[system].cannotObserveHistory
        : SYSTEM_INFO[system].cannotObserve,
      findings: touched(system),
    };
  });

  const activities = correlation.orders.flatMap((e) =>
    e.processes.flatMap((p) => p.item.activities ?? [])
  );
  const allJourneys = journeysWithSegments(correlation, activities);
  const sampled = selectJourneyRefs(findings, charges, allJourneys.map((j) => j.orderRef));
  const journeys = sampled.flatMap((ref) => {
    const journey = allJourneys.find((j) => j.orderRef === ref);
    if (!journey) return [];
    return [{
      ...journey,
      findings: findings.filter((f) => f.evidence.some((e) => e.orderRef === ref)).map((f) => f.id),
    }];
  });

  // Without the gate no one marked the rules whose system was never read: "found nothing"
  // would be false for them, so they are not evaluable (M5-13).
  for (const outcome of outcomes) {
    if (outcome.outcome !== "nothing_found") continue;
    const missing = (RULE_SYSTEMS[outcome.id] ?? ["OMS"]).filter((system) =>
      !reportSources.some((r) => r.system === system)
    );
    if (missing.length > 0) {
      outcome.outcome = "not_evaluable";
      outcome.reason = `${missing.join(" and ")} ${missing.length === 1 ? "was" : "were"} not read`;
    }
  }

  const inputsHash = await sha256(reportSources.map((s) => s.sha256).join("\n"));
  const configHash = await sha256(canonical(config));
  const rulesHash = await sha256(RULES.map((r) => r.version).join("\n"));
  const simulated = reportSources.some((s) => s.simulated);
  const totals = computeTotals(findings, charges);
  const totalsLow = computeTotals(low.found, low.charged);
  const totalsHigh = computeTotals(high.found, high.charged);
  const withRange = (t: { hours: number }, lo: number, hi: number) => ({
    hours: t.hours,
    hoursLow: lo,
    hoursHigh: hi,
  });

  const report: AuditReport = {
    schemaVersion: SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    run: {
      id: (await sha256(`${inputsHash}\n${configHash}\n${rulesHash}`)).slice(0, 16),
      generatedAt: deps.clock.nowIso(),
      inputsHash,
      configHash,
      rulesHash,
    },
    sources: reportSources,
    labels: {
      // Only a source that labels itself simulated is known to hold invented data.
      syntheticData: simulated,
      simulatedIntegration: simulated,
      estimatedImpact: true,
    },
    config,
    correlation: {
      links: summarizeLinks(correlation.links),
      unresolved: correlation.unresolved.serviceOrders.length +
        correlation.unresolved.processes.length + correlation.unresolved.attempts.length,
      unmapped: correlation.unmapped.reduce((sum, u) => sum + u.count, 0),
    },
    systems,
    findings,
    overlap: totals.overlap,
    totals: {
      gross: withRange(totals.gross, totalsLow.gross.hours, totalsHigh.gross.hours),
      net: withRange(totals.net, totalsLow.net.hours, totalsHigh.net.hours),
    },
    period,
    scaling: scalingOf(period, correlation.orders.length, config.ordersPerMonth),
    assumptions,
    sensitivity,
    rules: outcomes,
    scope: { orders: correlation.orders.length },
    journeys: journeys.map((j) => ({
      ...j,
      story: buildStory(
        correlation.orders.find((e) => e.order.orderRef === j.orderRef)!,
        findings,
      ),
    })),
    waiting: stageTimes(allJourneys, charges, correlation.orders.length),
    orderViews: orderViewsOf(correlation.orders, findings),
    sampling: samplingNote({
      method: "full",
      size: correlation.orders.length,
      population: correlation.orders.length,
    }),
  };

  return {
    report,
    findings,
    charges,
    journeys,
    quality,
    correlation,
    warnings: prepared.warnings,
    records: recordsOf(prepared),
  };
}
