// SPDX-License-Identifier: MIT
/**
 * Domain model: the contracts every other layer depends on.
 *
 * This directory has no I/O and imports nothing from outside itself. Rules,
 * reconstruction and impact math live here from milestone M2 on; until then
 * these are types only.
 */

export type SystemId = "CAT" | "OMS" | "BPM" | "PROV" | "BILL";

export type EntityKind =
  | "order"
  | "service_order"
  | "work_order"
  | "process"
  | "activity"
  | "attempt"
  | "charge";

export type Actor = "system" | "human" | "partner";

export type OrderState =
  | "DRAFT"
  | "SUBMITTED"
  | "VALIDATED"
  | "DECOMPOSED"
  | "SCHEDULED"
  | "INSTALLED"
  | "PROVISIONING"
  | "ACTIVE"
  | "FAILED"
  | "CANCELLED"
  /** Refused by validation before decomposition; not the same as a failure downstream. */
  | "REJECTED"
  | "HELD"
  | "PARTIAL"
  | "CANCELLING"
  /** The source's state is not in the mapping table. Rules neither count it as failed nor as active. */
  | "UNMAPPED";

export const TERMINAL_STATES: readonly OrderState[] = [
  "ACTIVE",
  "FAILED",
  "CANCELLED",
  "REJECTED",
];

export function isTerminal(state: OrderState): boolean {
  return TERMINAL_STATES.includes(state);
}

/**
 * Where a record came from (M1-02), kept on the entities so a finding can point at its
 * proof. The source system is the entity's own system; this holds the rest.
 *
 * Two different times exist and must not be mixed: the time the thing **happened**
 * (`Event.at`, `Order.submittedAt`, `ServiceOrder.createdAt`) and the time it was
 * **observed** (`retrievedAt`, below).
 */
export interface Provenance {
  /** The record's own id in the source system, for example `ORD-1005`. */
  externalId: string;
  /** What was read: the collection URL for an API, the file path for an export. */
  endpoint: string;
  /** When it was read, ISO 8601 UTC. Observation time, never the time the event happened. */
  retrievedAt: string;
  /** True when the source labels itself simulated (the TMF stub does). */
  simulated: boolean;
  /**
   * `snapshot`: the state of a resource when it was read, with no record of how it got there
   * (an API). `history`: transitions with their own timestamps (an event export). A rule that
   * needs durations or transitions must refuse `snapshot` evidence rather than guess.
   */
  kind: "snapshot" | "history";
}

/** The only ingestible unit: append-only, immutable, system-agnostic. */
export interface Event {
  eventId: string;
  /** When it happened (occurrence time), ISO 8601 UTC. Observation time is in `provenance`. */
  at: string;
  system: SystemId;
  entity: EntityKind;
  entityId: string;
  /** System-specific state, normalized to OrderState where possible. */
  state: string;
  actor: Actor;
  orderRef?: string;
  soRef?: string;
  attrs?: Record<string, unknown>;
  provenance?: Provenance;
}

// Catalog -------------------------------------------------------------------

export interface CatalogAttribute {
  name: string;
  type: "string" | "number" | "boolean";
  required: boolean;
  /** Systems that read this attribute. Missing PROV attributes are finding R02. */
  usedBy: SystemId[];
}

export interface Spec {
  specId: string;
  name: string;
  serviceType: string;
  attributes: CatalogAttribute[];
}

export interface OfferVersion {
  version: string;
  /** ISO 8601, UTC. */
  validFrom: string;
  validTo: string | null;
  priceUsd: number;
  specId: string;
}

export interface Offer {
  offerId: string;
  name: string;
  family: string;
  status: "active" | "retired";
  versions: OfferVersion[];
}

export interface Catalog {
  offers: Offer[];
  specs: Spec[];
}

// Orders --------------------------------------------------------------------

/** What an order line or a service order does to the product (TMF `action`). */
export type ItemAction = "add" | "modify" | "delete" | "noChange";

/** One line of a product order (M2-08). `Order.offerId` stays the offer of the first line. */
export interface OrderItem {
  itemRef: string;
  offerId: string;
  /** The spec the line sells, when the source says; absent is unknown. */
  specId?: string;
  action?: ItemAction;
  /** The bundle line this one belongs to. */
  parentItem?: string;
  /** The item (of an earlier order) this line replaces, and the one that replaced it. */
  replacesItem?: string;
  supersededByItem?: string;
}

export interface Order {
  orderRef: string;
  submittedAt: string;
  /** The timestamp as the file wrote it, kept when it is not already ISO 8601 UTC (M5-08). */
  submittedAtRaw?: string;
  state: OrderState;
  offerId: string;
  offerVersion: string;
  /** The state exactly as the source wrote it (M2-05); absent for data not read from an API. */
  rawState?: string;
  /** The order this one replaces (an amendment); the replaced order ends `CANCELLED`. */
  replacesOrderRef?: string;
  /** The order that replaced this one; the reverse of `replacesOrderRef`, when the source says. */
  supersededByOrderRef?: string;
  /** The lines with offer, spec, action and bundle parent (M2-08), when the source has them. */
  items?: OrderItem[];
  /** Ids of the order lines, when the source exposes them. Service orders point at one. */
  itemRefs?: string[];
  provenance?: Provenance;
}

export interface ServiceOrder {
  soRef: string;
  orderRef: string;
  specId: string;
  state: OrderState;
  /** The state exactly as the source wrote it (M2-05). */
  rawState?: string;
  createdAt: string;
  /** The timestamp as the file wrote it, kept when it is not already ISO 8601 UTC (M5-08). */
  createdAtRaw?: string;
  /** What this service order does to its item; absent is unknown (M2-08). */
  action?: ItemAction;
  /** Terminal assigned to the service. PROV attempts link back through it. */
  terminalSerial?: string;
  /**
   * The product order item this service order decomposes. R04 keys on it: two service
   * orders over one item is a duplicate, two over different items is a multi-line order.
   */
  productOrderItemRef?: string;
  /**
   * Every product-order item this service order decomposes (M2-11).
   * `productOrderItemRef` stays the first, for callers that read one.
   */
  itemRefs?: string[];
  provenance?: Provenance;
}

/** One charge, credit or equipment line from the billing export (M1-06). No money amounts. */
export type ChargeKind = "recurring" | "one_off" | "credit" | "equipment";

export interface BillingCharge {
  chargeRef: string;
  /** The product order, when the export names it. */
  orderRef?: string;
  soRef?: string;
  /** When billing started, or when the credit was issued. ISO 8601 UTC. */
  billedAt: string;
  kind: ChargeKind;
  /** The activation attempt a credit refers to, when the export names it. */
  attemptRef?: string;
  provenance?: Provenance;
}

export interface WorkOrder {
  woRef: string;
  soRef: string;
  kind: "installation" | "activation" | "recovery";
  state: string;
  createdAt: string;
}

export interface ProcessInstance {
  processId: string;
  /** Null when the process only carries a business key. That absence is R05. */
  soRef: string | null;
  businessKey: string | null;
  state: string;
  startedAt: string;
  endedAt: string | null;
  /** The start as the file wrote it, kept when not already ISO 8601 UTC (M5-08). */
  startedAtRaw?: string;
  /** The tasks the process ran, when the source nests them (files do; the TMF stub does not). */
  tasks?: ProcessTask[];
  /** M2-10, all optional: filled when the source has them, required by nothing. */
  activities?: Activity[];
  incidents?: ProcessIncident[];
  suspended?: boolean;
  endReason?: string;
  parentProcessId?: string;
  rootProcessId?: string;
  processDefinitionKey?: string;
  processDefinitionVersion?: string;
  loopIndex?: number;
  variables?: Record<string, string | number | boolean>;
  /** What kind of record this is: a snapshot has no history of the steps. */
  evidenceKind?: "snapshot" | "history";
  provenance?: Provenance;
}

/** A failure the orchestrator raised on a process (M2-10). */
export interface ProcessIncident {
  type: string;
  createdAt: string;
  resolvedAt?: string;
  message?: string;
}

/** One task of a process: enough to tell a manual step from an automatic one (R02). */
export interface ProcessTask {
  name: string;
  actor: Actor;
}

export interface Activity {
  processId: string;
  /** 1-based order inside the process. */
  sequence: number;
  kind: "task" | "timer" | "gateway";
  name: string;
  actor: Actor;
  startedAt: string;
  endedAt: string | null;
  /** True when a timer fired. An expired timer with no handler is R03. */
  timerExpired?: boolean;
  /** M2-10, all optional. */
  timerKind?: "boundary" | "intermediate" | "escalation";
  interrupting?: boolean;
  attachedTo?: string;
  dueDate?: string;
  firedAt?: string;
  nextActivityId?: string;
  /** Human task identity: queue time (created to claimed) is told from work (claimed to ended). */
  taskId?: string;
  assignee?: string;
  candidateGroup?: string;
  createdAt?: string;
  claimedAt?: string;
  dueAt?: string;
  /** True for an event subprocess, which the segments and rules do not model (M2-10). */
  eventSubprocess?: boolean;
}

export interface ProvisioningAttempt {
  attemptId: string;
  /** Null when the attempt only carries the terminal serial. That absence is R05. */
  soRef: string | null;
  serial: string;
  state: "pending" | "failed" | "succeeded" | "unmapped";
  /** The state exactly as the source wrote it (M2-05). */
  rawState?: string;
  errorCode: string | null;
  startedAt: string;
  endedAt: string | null;
  /** The timestamps as the file wrote them, kept when not already ISO 8601 UTC (M5-08). */
  startedAtRaw?: string;
  endedAtRaw?: string;
  /** M2-07, all optional: filled when the source has them, required by nothing. */
  attemptNo?: number;
  operation?: AttemptOperation;
  requestId?: string;
  /** When the provisioning system called back, ISO 8601 UTC. */
  callbackAt?: string;
  /** `timeout` means the outcome is unknown; `failed` means it is known. */
  outcome?: AttemptOutcome;
  provenance?: Provenance;
}

export type AttemptOperation = "activate" | "suspend" | "deactivate" | "modify";
export type AttemptOutcome = "succeeded" | "failed" | "timeout" | "pending";

// Reconstruction ------------------------------------------------------------

export type SegmentKind = "work" | "wait" | "gap" | "queue";

export interface Segment {
  system: SystemId;
  from: string;
  to: string;
  kind: SegmentKind;
  state: string;
  actor?: Actor;
  /** False on a human task whose queue time cannot be told from its work (no claim time). */
  queueSeparable?: false;
}

export interface CorrelationReport {
  strong: boolean;
  /** Human-readable description of every link resolved by a time window. */
  gaps: string[];
}

export interface OrderJourney {
  orderRef: string;
  segments: Segment[];
  /** Why `segments` is empty when the evidence cannot support it (a snapshot has no history). */
  segmentsUnavailable?: string;
  /** Rule ids that fired on this journey. */
  findings: string[];
  correlation: CorrelationReport;
}

/** Median and 90th percentile of one kind of time at a stage. Null when that kind did not occur. */
export interface StagePercentiles {
  medianHours: number | null;
  p90Hours: number | null;
}

/**
 * Measured time at one system and stage (M4-10). Hours here are read from dated history.
 * They are not an estimate and are never multiplied by a rate.
 */
export interface StageTime {
  system: SystemId;
  /** The segment state: an activity name, or `no_evidence` for a gap. */
  stage: string;
  /** Orders that have at least one segment at this stage. */
  orders: number;
  work: StagePercentiles;
  wait: StagePercentiles;
  queue: StagePercentiles;
  gap: StagePercentiles;
  /** Sum of wait, queue and gap hours at this stage. Work is not waiting. */
  waitingHours: number;
}

/** Where the measured waiting accumulates (M4-10). Absent the history, it is not measurable. */
export interface WaitingReport {
  measurable: boolean;
  /** `not measurable` when the evidence is a snapshot; null when it is measured. */
  reason: string | null;
  stages: StageTime[];
  mostWaiting: {
    system: SystemId;
    stage: string;
    waitingHours: number;
    /** Rule ids whose orders concentrate this waiting. Derived, not declared. */
    findings: string[];
  } | null;
}

// Findings and impact -------------------------------------------------------

export type Severity = "critical" | "high" | "medium";

/** Version of the file contract in `docs/architecture/report-schema.md`. */
export const SCHEMA_VERSION = "findings/2";

/** At most this many orders go in `Finding.evidence`; `evidenceTotal` says how many exist. */
export const EVIDENCE_SAMPLE_MAX = 20;

/** One record that proves part of a finding, named by system, external id and endpoint. */
export interface RecordRef {
  system: SystemId;
  externalId: string;
  endpoint: string;
}

export interface EvidenceRef {
  orderRef: string;
  eventIds: string[];
  /** The records behind the order's evidence, so a person can open them in their source. */
  records: RecordRef[];
  note?: string;
}

/** The distinct orders of a list of evidence, sorted. */
export function orderRefsOf(evidence: readonly EvidenceRef[]): string[] {
  return [...new Set(evidence.map((e) => e.orderRef))].sort();
}

export type CostKind = "recurring" | "one_off" | "accumulated_to_period_end";

/**
 * `measured`: counted in the evidence. `rate_assumption`: hours from a rate in `config.json`.
 * `not_observed`: the source cannot show it.
 */
export type CostBasis = "measured" | "rate_assumption" | "not_observed";

/** A number taken from `config.json`, named by its dotted key, for example `rates.cleanup_minutes`. */
export interface CostInput {
  key: string;
  value: number;
  /** Where the rate comes from, who owns it and when it was set (M5-07); may be null until then. */
  source: string | null;
  owner: string | null;
  date: string | null;
}

export interface CostTerm {
  name: string;
  hours: number;
  /** The basis of the hours: a rate is `rate_assumption` even when its count is measured. */
  basis: CostBasis;
  /** The count the term multiplies, when the evidence measured one (orders, duplicates). */
  observed: number | null;
  /** Keys of `Cost.inputs` the term uses. */
  inputKeys: string[];
}

export interface UnmeasuredTerm {
  term: string;
  reason: string;
}

export interface Cost {
  kind: CostKind;
  /** Days the hours cover (recurring and accumulated kinds); null for a one-off. */
  periodDays: number | null;
  /** How the amount became "per month", or null when it did not need to. */
  normalisation: string | null;
  hoursMonth: number;
  /**
   * The same hours with every rate at its `low` and at its `high` value (M5-07). With rates
   * that are a single number both equal `hoursMonth`.
   */
  hoursLow: number;
  hoursHigh: number;
  /** The formula of `rules.md`, as text. */
  formula: string;
  inputs: CostInput[];
  terms: CostTerm[];
  unmeasured: UnmeasuredTerm[];
}

export type FindingStatus =
  | "detected"
  | "suspected"
  | "not_detected"
  | "insufficient_evidence"
  | "not_evaluable"
  /** The pattern is there, but the client has not confirmed why (M3-16). Hours are not confirmed. */
  | "to_validate";

export type EvidenceLevel = "strong" | "weak" | "history";

export interface Confidence {
  level: "confirmed" | "possible";
  /** Share of the links the evidence rests on that are not `explicit`. */
  inferredLinkShare: number;
}

/**
 * What would change if the cause were fixed (M4-09). Always a projection: it is derived from
 * the same orders and rates as the estimate and says which orders it assumes the fix removes.
 */
export interface Scenario {
  /** The fix, in words: add the attribute, retry within 24 h, deduplicate. */
  fix: string;
  /** Why those orders, and only those, are assumed to drop out. */
  mechanism: string;
  /** Orders the fix is assumed to remove. */
  fixedOrders: number;
  ordersAfter: number;
  /** The estimate that remains for the orders that stay, at the base rates. */
  hoursAfter: number;
  kind: "projection";
}

export interface Finding {
  /** The rule, for example `R04`. */
  id: string;
  /** The rule and its version, for example `R04@2`. */
  ruleVersion: string;
  title: string;
  /** One sentence a non-specialist understands. */
  plainSummary: string;
  /** The system, or the seam between two systems, where it happens (for example `OMS`). */
  where: string;
  severity: Severity;
  status: FindingStatus;
  affectedOrders: number;
  shareOfOrders: number;
  evidenceLevel: EvidenceLevel;
  /** A sample of at most `EVIDENCE_SAMPLE_MAX` orders. */
  evidence: EvidenceRef[];
  evidenceTotal: number;
  /** Every order the finding names, sorted and without repeats: the complete list behind the sample (M5-20). */
  affectedOrderRefs: string[];
  confidence: Confidence;
  /** False when the finding stays out of the net total (R05, D-11). */
  inTotal: boolean;
  /** Rule-specific counts (R04@2): groups, extras, cause, reached activation. */
  breakdown?: Record<string, number>;
  cost: Cost;
  /** The projection "if the cause is fixed" (M4-09). */
  scenario: Scenario;
  recommendation: string;
}

// The report (findings/2) -----------------------------------------------------

export interface ReportRun {
  id: string;
  generatedAt: string;
  inputsHash: string;
  configHash: string;
  rulesHash: string;
}

export interface ReportSource {
  system: SystemId;
  /** Name of the reader, for example `TMF622 productOrder`. */
  name: string;
  kind: "tmf-api" | "file";
  /** The endpoint or path the records came from. */
  endpoint: string;
  simulated: boolean;
  evidenceKind: "snapshot" | "history";
  records: number;
  rowsRead: number;
  rowsDiscarded: number;
  /** Fingerprint of the records as read (not of their provenance). */
  sha256: string;
}

export interface ReportLabels {
  syntheticData: boolean;
  simulatedIntegration: boolean;
  estimatedImpact: boolean;
}

export interface ReportCorrelation {
  /** Link counts by kind and confidence, zeros included. */
  links: Record<string, Record<string, number>>;
  /** Records that could not be placed under exactly one order. */
  unresolved: number;
  /** Records whose state was not recognised (M2-05), summed over `CorrelationResult.unmapped`. */
  unmapped: number;
}

export interface ReportSystem {
  system: SystemId;
  name: string;
  role: string;
  /** 1-based position in the order-to-activate flow. */
  position: number;
  read: boolean;
  sourceKind: "tmf-api" | "file" | null;
  records: number;
  /** Share of orders with a record from this system; null when the system was not read. */
  coverage: number | null;
  cannotObserve: string[];
  /** Ids of the findings whose evidence touches this system. */
  findings: string[];
}

export interface ReportTotals {
  hours: number;
  /** The same total with every rate at its low and at its high value (M5-07). */
  hoursLow: number;
  hoursHigh: number;
}

/** Where a parameter comes from. `example` means the config declares no source. */
export type ParameterSource = "client" | "benchmark" | "assumption" | "example";

/** One row of the assumptions table (M4-09, M5-07): a rate or threshold a rule used. */
export interface AssumptionRow {
  /** Dotted key of `config.json`, for example `rates.cleanup_minutes`. */
  key: string;
  unit: "minutes" | "hours";
  value: number;
  low: number;
  high: number;
  source: ParameterSource;
  owner: string | null;
  date: string | null;
  /** Ids of the findings that use it. */
  usedBy: string[];
}

/** How far the net total moves when one rate goes from its low to its high value (M5-07). */
export interface SensitivityRow {
  key: string;
  low: number;
  high: number;
  hoursAtLow: number;
  hoursAtHigh: number;
  /** `hoursAtHigh - hoursAtLow`; rows are ordered by it, largest first. */
  swing: number;
}

/** What happened to each rule in this run: `nothing_found` is not `not_evaluable`. */
export interface RuleOutcome {
  id: string;
  title: string;
  version: string;
  outcome: "found" | "nothing_found" | "not_evaluable";
  reason: string | null;
}

export interface ReportOverlap {
  /** Order -> the rule ids that charge it, only for orders touched by two or more rules. */
  byOrder: Record<string, string[]>;
  /** Each pair of rules that share orders, and how many (M4-05). */
  pairs: { rules: string[]; orders: number }[];
}

/** One step of the story of an order (M4-04). */
export interface StoryStep {
  /** When it happened, ISO 8601 UTC; null when the step is not observed. */
  at: string | null;
  system: SystemId;
  /** One plain sentence, from a template per event kind. */
  what: string;
  /** The record that proves the step; null when none exists. */
  record: { id: string; endpoint: string } | null;
  /** The finding that starts at this step, if any. */
  finding: string | null;
  /** False when the step is inferred or missing from the source. */
  observed: boolean;
  /** Why the step is not observed; null when it is. */
  reason: string | null;
}

export interface ReportJourney extends OrderJourney {
  /** The order told step by step (M4-04). */
  story: StoryStep[];
}

/** The audited period and what was left out of it (M5-08). */
export interface ReportPeriod {
  /** ISO 8601 UTC. */
  start: string;
  end: string;
  /** True when the mapping declared it; false when it is the span of the order export. */
  declared: boolean;
  /** Records outside a declared period, removed before the rules ran. */
  removed: { orders: number; serviceOrders: number; processes: number; attempts: number };
}

/** How hours in the audited data become hours per month (M5-08); additive, not yet applied. */
export interface ReportScaling {
  ordersInPeriod: number;
  ordersPerMonth: number;
  periodDays: number;
  /** Orders per 30 days seen in the period. */
  observedOrdersPerMonth: number;
  /** `ordersPerMonth / ordersInPeriod`: 1 when the period holds exactly the monthly volume. */
  factor: number;
  formula: string;
}

/** The whole report: this is `findings/2`. The file uses the snake_case form of these keys. */
export interface AuditReport {
  schemaVersion: typeof SCHEMA_VERSION;
  engineVersion: string;
  run: ReportRun;
  sources: ReportSource[];
  labels: ReportLabels;
  config: ImpactConfig;
  correlation: ReportCorrelation;
  systems: ReportSystem[];
  findings: Finding[];
  overlap: ReportOverlap;
  /** `gross` adds every finding in the total; `net` counts each order once (M4-05). */
  totals: { gross: ReportTotals; net: ReportTotals };
  /** Every rate and threshold the findings use, with its source (M4-09). */
  assumptions: AssumptionRow[];
  /** Which rate moves the net total most; empty when no rate has a range (M5-07). */
  sensitivity: SensitivityRow[];
  /** One entry per registered rule, so "0 findings" and "not evaluated" stay apart (M5-13). */
  rules: RuleOutcome[];
  /** What the run read, for the cover (M5-13). */
  scope: { orders: number };
  journeys: ReportJourney[];
  /** M5-08, additive. */
  period?: ReportPeriod;
  scaling?: ReportScaling;
  /** Measured time per stage (M4-10). Not part of `totals`. */
  waiting: WaitingReport;
  /** Orders that carry a finding, for the lookup (M4-08). */
  orderViews?: OrderView[];
  /** Full export or a declared sample (M5-16). */
  sampling?: SamplingNote;
}

export interface ImpactRates {
  manualMinutes: number;
  dailyFollowupMinutes: number;
  cleanupMinutes: number;
  investigationMinutes: number;
}

export interface ImpactThresholds {
  retryWindowHours: number;
  stuckAfterHours: number;
  duplicateWindowMinutes: number;
  /** Whether the two hour thresholds count calendar hours (default) or business hours (M5-08). */
  retryWindowBasis?: HoursBasis;
  stuckAfterBasis?: HoursBasis;
}

export type HoursBasis = "calendar" | "business";

/** The client's working time, for thresholds declared in business hours (M5-08). */
export interface BusinessCalendar {
  /** 1 Monday to 7 Sunday. */
  weekdays: number[];
  /** Local hours, 0 to 24; `endHour` is after `startHour`. */
  startHour: number;
  endHour: number;
  /** IANA zone the hours are local to; UTC when absent. */
  timeZone?: string;
  /** Local dates (`yyyy-mm-dd`) that are not working days. */
  holidays?: string[];
}

/** How a provisioning error code is treated by R01 (M3-09). */
export type ErrorClass = "transient" | "permanent" | "maintenance" | "unknown";

export interface ErrorClassEntry {
  code: string;
  class: ErrorClass;
}

/** A planned window in which provisioning failures are expected; ISO 8601 UTC. */
export interface MaintenanceWindow {
  from: string;
  to: string;
}

/**
 * A declared fact of the client's process (M3-04): this attribute must exist in the spec for
 * `requiredBy` to work, and `viaTask` is the manual task that fills it when it is missing.
 */
export interface ActivationRequirement {
  attribute: string;
  requiredBy: SystemId;
  viaTask: string;
  /**
   * The client confirmed that the manual task exists because the attribute is missing (M3-16).
   * Absent or true: the hours are confirmed. False: the finding is `to_validate` and its hours
   * use the low end of the rate, outside the confirmed total.
   */
  confirmed?: boolean;
}

export interface R01Config {
  errorClasses: ErrorClassEntry[];
  maintenanceWindows: MaintenanceWindow[];
  /** A `pending` attempt older than this is reported as "old pending", not as a failure. */
  oldPendingHours: number;
}

export interface R02Config {
  activationRequirements: ActivationRequirement[];
}

/** R03 (M3-07): what counts as a compensation is declared, not hard-coded. */
export interface R03Config {
  /** Names of the activities that recover an expired timer (a task, a manual step). */
  compensationActivities: string[];
  /** Names of the timer activities R03 watches. */
  timerActivities: string[];
  /** Names of child process definitions that count as a compensation. */
  compensationProcesses?: string[];
  /** Names of human fallout tasks: a process waiting on one is "in human management". */
  humanManagementTasks?: string[];
}

/** R06: silence after which a non-terminal order is stuck. Uses `thresholds.stuck_after_hours`. */
export interface R06Config {
  /** States that are a deliberate pause, not aging. Default `SUSPENDED`. */
  pausedStates?: OrderState[];
}

/** R11 and the activation family. */
export interface ActivationFamilyConfig {
  /** Success after at least this many attempts is hidden retry work. Default 2. */
  minAttempts?: number;
  /** This many attempts inside the retry window is a storm. Default 5. */
  stormAttempts?: number;
  /** The same task name this many times is a rework loop. Default 3. */
  reworkRepeats?: number;
  /** Assignee changes that count as ping-pong. Default 4. */
  pingPongHandoffs?: number;
  /** The same fallout task this many times is re-entrant. Default 2. */
  falloutRepeats?: number;
  /** Fallout task names. Default `fallout_review`. */
  falloutTasks?: string[];
}

/** Per-rule settings; every part is optional and a missing part means "none declared". */
export interface RuleSettings {
  r01?: R01Config;
  r02?: R02Config;
  r03?: R03Config;
  r06?: R06Config;
  activation?: ActivationFamilyConfig;
}

/** One order as the report's lookup shows it (M4-08). */
export interface OrderView {
  orderRef: string;
  state: OrderState;
  /** Finding ids, in rule order. */
  findings: string[];
  /** Titles, same order as `findings`, so the page can show them without the code alone. */
  titles: string[];
  records: { system: SystemId; externalId: string }[];
}

/**
 * Whether this run is the whole export or a sample (M5-16). Extrapolation is allowed only
 * when `extrapolated` is true, and then `errorInterval` is the 95% interval on a proportion.
 */
export interface SamplingNote {
  method: "full" | "random";
  size: number;
  population: number;
  extrapolated: boolean;
  /** Half-width of a 95% interval on a proportion, or null when the run is the whole export. */
  errorInterval: number | null;
  note: string;
}

/**
 * What `config.json` says about one rate or threshold beyond its base value (M5-07). A rate
 * written as a plain number has no entry. Keys of `ImpactConfig.parameters` are the dotted
 * snake_case keys of the file, for example `rates.cleanup_minutes`.
 */
export interface ParameterMeta {
  low?: number;
  high?: number;
  source?: ParameterSource;
  owner?: string;
  date?: string;
}

export interface ImpactConfig {
  ordersPerMonth: number;
  /** The base value of each rate. */
  rates: ImpactRates;
  thresholds: ImpactThresholds;
  rules?: RuleSettings;
  parameters?: Record<string, ParameterMeta>;
  /** Required when a threshold is declared in business hours. */
  calendar?: BusinessCalendar;
}
