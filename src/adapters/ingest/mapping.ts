// SPDX-License-Identifier: MIT
/**
 * The mapping file (`mapping.json`, M5-05): how one client's exports become the canonical
 * fields. It is configuration, so a new client needs a new file, not new code. The format is
 * documented in `docs/architecture/mapping.md`. Keys are snake_case (D-14); the types here
 * are camelCase. Pure: the text comes in, a validated `Mapping` or a `MappingError` goes out.
 */

import { checkDateFormat, isNamedZone, parseOffset } from "./dates.ts";

/** A mapping that cannot be used. The message names the file, the line and the field. */
export class MappingError extends Error {
  constructor(file: string, line: number | null, field: string, why: string) {
    super(`${file}${line === null ? "" : `:${line}`} field "${field}": ${why}`);
    this.name = "MappingError";
  }
}

export interface IdRule {
  case?: "upper" | "lower";
  stripPrefix?: string;
  stripLeadingZeros?: boolean;
  addPrefix?: string;
}

/** Client value (any case) to the canonical value. */
export type StateTable = Record<string, string>;

export type BlockName = "oms" | "bpm" | "prov" | "billing";

/**
 * Another file of the same system, joined to the main file by a declared key (M5-24).
 * Without `as` each row of the main file takes the fields of its one matching row; with `as`
 * every matching row becomes an object in a list under that field (activities, incidents).
 */
export interface JoinMapping {
  file: string;
  /** The field both files carry, by its name in the files. */
  key: string;
  as?: string;
}

export interface BlockMapping {
  file: string;
  /** JSON lines blocks only: more files of the same system. */
  joins?: JoinMapping[];
  format: "csv" | "jsonl";
  delimiter: string;
  encoding: string;
  evidenceKind: "snapshot" | "history";
  dateFormat: string;
  /** Minutes east of UTC; 0 for a named zone, which is read through `zone`. */
  offsetMinutes: number;
  /** A named IANA zone (`America/Bogota`); null for `UTC` or a fixed offset. */
  timeZone: string | null;
  /** Canonical field to the client's column or key; null declares it not observable. */
  columns: Record<string, string | null>;
  ids: Record<string, IdRule>;
  /** Tables by name: `order`, `service_order`, `work_order_kind`, `work_order`, `process`, `attempt`. */
  states: Record<string, StateTable>;
  /** `fail` stops on a value the table lacks; `unmapped` keeps the row and counts it. */
  onUnknownState: "fail" | "unmapped";
  /** OMS only: every order sells one line, so its item is `<order>-1`. */
  singleLineOrders: boolean;
  /** BPM only: the nested activity fields, canonical to the client's key. */
  activityFields: Record<string, string | null>;
  /**
   * Fields marked `pii: true` (M5-12). They are dropped at the reading boundary: `columns`
   * holds `null` for them, so they never reach a rule, a finding or the report.
   */
  pii?: string[];
}

export interface CatalogMapping {
  file: string;
  evidenceKind: "snapshot" | "history";
}

/** The audited period, as UTC instants (M5-08); the gate measures each system against it. */
export interface PeriodMapping {
  start: string;
  end: string;
}

/** Gate thresholds a client may change (M5-10); absent keys keep the defaults. */
export interface QualityMapping {
  minRows?: number;
  minWindowCoverage?: number;
  maxOrphanShare?: number;
  maxUnknownStateShare?: number;
}

export interface Mapping {
  /** The audited period; absent means the span of the order export. */
  period?: PeriodMapping;
  quality?: QualityMapping;
  /** True when the files hold invented data; the report then says so. */
  simulated: boolean;
  catalog?: CatalogMapping;
  oms: BlockMapping;
  bpm?: BlockMapping;
  prov: BlockMapping;
  /** Billing export (M1-06). Absent when the client did not provide one. */
  billing?: BlockMapping;
}

/** The canonical fields of each block: `true` when the engine cannot run without it. */
export const FIELDS: Record<BlockName, Record<string, boolean>> = {
  oms: {
    order_ref: true,
    submitted_at: true,
    order_state: true,
    offer_id: true,
    offer_version: false,
    replaces_order_ref: false,
    so_ref: true,
    spec_id: true,
    so_state: true,
    so_created_at: true,
    terminal_serial: false,
    so_action: false,
    item_ref: false,
    item_offer_id: false,
    item_spec_id: false,
    item_action: false,
    parent_item_ref: false,
    replaces_item_ref: false,
    wo_ref: false,
    wo_kind: false,
    wo_state: false,
    wo_created_at: false,
  },
  bpm: {
    process_id: true,
    so_ref: false,
    business_key: false,
    state: true,
    started_at: true,
    ended_at: false,
    activities: false,
  },
  prov: {
    attempt_id: true,
    so_ref: false,
    serial: false,
    state: true,
    error_code: false,
    started_at: true,
    ended_at: false,
  },
  billing: {
    charge_ref: true,
    order_ref: false,
    so_ref: false,
    billed_at: true,
    kind: true,
    attempt_ref: false,
  },
};

/**
 * Fields added after the first mappings were written (M2-08). A mapping may leave them out:
 * an absent one is simply not read, and is not reported as "not observable".
 */
export const OMITTABLE: Record<BlockName, string[]> = {
  oms: [
    "so_action",
    "item_ref",
    "item_offer_id",
    "item_spec_id",
    "item_action",
    "parent_item_ref",
    "replaces_item_ref",
  ],
  bpm: [],
  prov: [],
  billing: ["attempt_ref"],
};

export const ACTIVITY_FIELDS: Record<string, boolean> = {
  sequence: false,
  kind: false,
  name: false,
  actor: false,
  started_at: true,
  ended_at: false,
  timer_expired: false,
};

/**
 * M2-10: optional fields a mapping may declare; one it leaves out is read as not observable,
 * so mappings written before the BPM model v2 stay valid.
 */
export const BPM_EXTRA_FIELDS: readonly string[] = [
  "suspended",
  "end_reason",
  "parent_process_id",
  "root_process_id",
  "process_definition_key",
  "process_definition_version",
  "loop_index",
  "incidents",
];
export const ACTIVITY_EXTRA_FIELDS: readonly string[] = [
  "timer_kind",
  "interrupting",
  "attached_to",
  "due_date",
  "fired_at",
  "next_activity_id",
  "task_id",
  "assignee",
  "candidate_group",
  "created_at",
  "claimed_at",
  "due_at",
  "event_subprocess",
];

/** Fields that hold an id, and so may carry id rules. */
export const ID_FIELDS: Record<BlockName, string[]> = {
  oms: [
    "order_ref",
    "so_ref",
    "wo_ref",
    "terminal_serial",
    "replaces_order_ref",
    "item_ref",
    "parent_item_ref",
    "replaces_item_ref",
  ],
  bpm: ["process_id", "so_ref", "business_key"],
  prov: ["attempt_id", "so_ref", "serial"],
  billing: ["charge_ref", "order_ref", "so_ref", "attempt_ref"],
};

const TABLES: Record<BlockName, string[]> = {
  oms: ["order", "service_order", "work_order_kind", "work_order"],
  bpm: ["process"],
  prov: ["attempt"],
  billing: [],
};

/** The canonical values a state table may translate to; other tables are free text. */
export const CANONICAL: Record<string, readonly string[]> = {
  order: [
    "DRAFT",
    "SUBMITTED",
    "VALIDATED",
    "DECOMPOSED",
    "SCHEDULED",
    "INSTALLED",
    "PROVISIONING",
    "ACTIVE",
    "FAILED",
    "CANCELLED",
    "REJECTED",
    "HELD",
    "PARTIAL",
    "CANCELLING",
  ],
  service_order: [],
  work_order_kind: ["installation", "activation", "recovery"],
  attempt: ["pending", "failed", "succeeded"],
};
CANONICAL.service_order = CANONICAL.order;

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The 1-based line of the last key of `path`, searched in order so repeated names resolve. */
function lineOf(text: string, path: readonly string[]): number | null {
  let from = 0;
  for (const key of path) {
    const at = text.indexOf(`"${key}"`, from);
    if (at < 0) return null;
    from = at;
  }
  return text.slice(0, from).split("\n").length;
}

/** Parses and validates the text of a mapping file; `where` is the path shown in errors. */
export function parseMapping(text: string, where: string): Mapping {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new MappingError(where, null, "(file)", `not valid JSON: ${(error as Error).message}`);
  }
  const fail = (path: string[], why: string): never => {
    throw new MappingError(where, lineOf(text, path), path.join("."), why);
  };

  const object = (value: unknown, path: string[], allowed: readonly string[]) => {
    if (!isObj(value)) return fail(path, "must be an object");
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) fail([...path, key], "unknown field");
    }
    return value;
  };
  const str = (value: unknown, path: string[]): string => {
    if (typeof value !== "string" || value === "") fail(path, "must be a non-empty text");
    return value as string;
  };
  const oneOf = <T extends string>(value: unknown, path: string[], list: readonly T[]): T => {
    if (!list.includes(value as T)) fail(path, `must be one of ${list.join(", ")}`);
    return value as T;
  };
  const kind = (value: unknown, path: string[]) =>
    value === undefined ? "history" as const : oneOf(value, path, ["snapshot", "history"]);

  const fieldMap = (
    value: unknown,
    path: string[],
    fields: Record<string, boolean>,
    extras: readonly string[] = [],
    omittable: readonly string[] = [],
  ): Record<string, string | null> => {
    const map = object(value, path, [...Object.keys(fields), ...extras]);
    const out: Record<string, string | null> = {};
    for (const field of extras) {
      const v = map[field];
      if (v !== undefined && v !== null) out[field] = str(v, [...path, field]);
    }
    for (const [field, required] of Object.entries(fields)) {
      const v = map[field];
      if (v === undefined && omittable.includes(field)) continue;
      if (v === undefined) {
        fail(
          path,
          `"${field}" is not declared: name its column, or null if the system does not have it`,
        );
      }
      if (v === null) {
        if (required) fail([...path, field], "is required and cannot be null");
        out[field] = null;
      } else out[field] = str(v, [...path, field]);
    }
    return out;
  };

  const top = object(raw, [], [
    "simulated",
    "period",
    "quality",
    "catalog",
    "oms",
    "bpm",
    "prov",
    "billing",
  ]);
  if (top.oms === undefined) fail([], 'the block "oms" is required');
  if (top.prov === undefined) fail([], 'the block "prov" is required');

  const block = (name: BlockName, value: unknown): BlockMapping => {
    const allowed = [
      "file",
      "format",
      "delimiter",
      "encoding",
      "evidence_kind",
      "date_format",
      "time_zone",
      "columns",
      "fields",
      "ids",
      "states",
      "on_unknown_state",
      "pii",
      ...(name === "oms" ? ["single_line_orders"] : ["join"]),
      ...(name === "bpm" ? ["activity_fields"] : []),
    ];
    const b = object(value, [name], allowed);
    const format = oneOf(b.format, [name, "format"], name === "oms" ? ["csv"] : ["jsonl"]);
    const dateFormat = b.date_format === undefined
      ? "iso8601"
      : str(b.date_format, [name, "date_format"]);
    const badFormat = checkDateFormat(dateFormat);
    if (badFormat) fail([name, "date_format"], badFormat);
    const zone = b.time_zone === undefined ? "UTC" : str(b.time_zone, [name, "time_zone"]);
    const fixed = parseOffset(zone);
    if (fixed === null && !isNamedZone(zone)) {
      fail(
        [name, "time_zone"],
        `"${zone}" is not UTC, an offset like -05:00 or a zone name like America/Bogota`,
      );
    }
    const offsetMinutes = fixed ?? 0;
    const timeZone = fixed === null ? zone : null;
    const encoding = b.encoding === undefined ? "utf-8" : str(b.encoding, [name, "encoding"]);
    try {
      new TextDecoder(encoding);
    } catch {
      fail([name, "encoding"], `"${encoding}" is not an encoding this runtime reads`);
    }
    const delimiter = b.delimiter === undefined ? "," : str(b.delimiter, [name, "delimiter"]);
    if (delimiter.length !== 1) fail([name, "delimiter"], "must be one character");

    const columnsKey = name === "oms" ? "columns" : "fields";
    const wrong = name === "oms" ? "fields" : "columns";
    if (b[wrong] !== undefined) {
      fail([name, wrong], `unknown field: this block uses "${columnsKey}"`);
    }
    const columns = fieldMap(
      b[columnsKey],
      [name, columnsKey],
      FIELDS[name],
      name === "bpm" ? BPM_EXTRA_FIELDS : [],
      OMITTABLE[name],
    );

    // M5-12: `"pii": { "<field>": true }` drops the field before anything reads it.
    const pii: string[] = [];
    if (b.pii !== undefined) {
      const marks = object(b.pii, [name, "pii"], Object.keys(columns));
      for (const [field, mark] of Object.entries(marks)) {
        if (typeof mark !== "boolean") fail([name, "pii", field], "must be true or false");
        if (mark !== true) continue;
        if (FIELDS[name][field] === true) {
          fail([name, "pii", field], "a required field cannot be dropped: the engine needs it");
        }
        pii.push(field);
        columns[field] = null;
      }
    }

    const ids: Record<string, IdRule> = {};
    if (b.ids !== undefined) {
      const idObj = object(b.ids, [name, "ids"], ID_FIELDS[name]);
      for (const [field, ruleRaw] of Object.entries(idObj)) {
        const path = [name, "ids", field];
        const r = object(ruleRaw, path, [
          "case",
          "strip_prefix",
          "strip_leading_zeros",
          "add_prefix",
        ]);
        const rule: IdRule = {};
        if (r.case !== undefined) {
          rule.case = oneOf(r.case, [...path, "case"], ["upper", "lower"] as const);
        }
        if (r.strip_prefix !== undefined) {
          rule.stripPrefix = str(r.strip_prefix, [...path, "strip_prefix"]);
        }
        if (r.add_prefix !== undefined) rule.addPrefix = str(r.add_prefix, [...path, "add_prefix"]);
        if (r.strip_leading_zeros !== undefined) {
          if (typeof r.strip_leading_zeros !== "boolean") {
            fail([...path, "strip_leading_zeros"], "must be true or false");
          }
          rule.stripLeadingZeros = r.strip_leading_zeros as boolean;
        }
        ids[field] = rule;
      }
    }

    const states: Record<string, StateTable> = {};
    if (b.states !== undefined) {
      const tables = object(b.states, [name, "states"], TABLES[name]);
      for (const [table, rows] of Object.entries(tables)) {
        const path = [name, "states", table];
        const t = object(rows, path, Object.keys(isObj(rows) ? rows : {}));
        const lower: StateTable = {};
        for (const [from, to] of Object.entries(t)) {
          const target = str(to, [...path, from]);
          const allowed = CANONICAL[table];
          const canonical = allowed?.find((a) => a.toLowerCase() === target.toLowerCase());
          if (allowed && !canonical) {
            fail([...path, from], `"${target}" is not a canonical value (${allowed.join(", ")})`);
          }
          lower[from.trim().toLowerCase()] = canonical ?? target;
        }
        states[table] = lower;
      }
    }

    let activityFields: Record<string, string | null> = {};
    if (name === "bpm") {
      activityFields = b.activity_fields === undefined
        ? Object.fromEntries(Object.keys(ACTIVITY_FIELDS).map((f) => [f, f]))
        : fieldMap(
          b.activity_fields,
          [name, "activity_fields"],
          ACTIVITY_FIELDS,
          ACTIVITY_EXTRA_FIELDS,
        );
    }

    const joins: JoinMapping[] = [];
    if (b.join !== undefined) {
      if (!Array.isArray(b.join)) fail([name, "join"], "must be a list of files to join");
      (b.join as unknown[]).forEach((raw, n) => {
        const path = [name, "join", String(n)];
        const j = object(raw, path, ["file", "key", "as"]);
        const entry: JoinMapping = {
          file: str(j.file, [...path, "file"]),
          key: str(j.key, [...path, "key"]),
        };
        if (j.as !== undefined) entry.as = str(j.as, [...path, "as"]);
        joins.push(entry);
      });
    }

    return {
      file: str(b.file, [name, "file"]),
      ...(joins.length > 0 ? { joins } : {}),
      format,
      delimiter,
      encoding,
      evidenceKind: kind(b.evidence_kind, [name, "evidence_kind"]),
      dateFormat,
      offsetMinutes,
      timeZone,
      columns,
      ids,
      states,
      onUnknownState: b.on_unknown_state === undefined
        ? "fail"
        : oneOf(b.on_unknown_state, [name, "on_unknown_state"], ["fail", "unmapped"]),
      singleLineOrders: name === "oms" && b.single_line_orders === true,
      activityFields,
      pii,
    };
  };

  if (top.simulated !== undefined && typeof top.simulated !== "boolean") {
    fail(["simulated"], "must be true or false");
  }
  const mapping: Mapping = {
    simulated: top.simulated === true,
    oms: block("oms", top.oms),
    prov: block("prov", top.prov),
  };
  if (top.billing !== undefined) mapping.billing = block("billing", top.billing);
  if (top.period !== undefined) {
    const p = object(top.period, ["period"], ["start", "end"]);
    const bound = (key: "start" | "end") => {
      const text = str(p[key], ["period", key]);
      const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
      const ms = Date.parse(dateOnly || /(Z|[+-]\d{2}:\d{2})$/.test(text) ? text : `${text}Z`);
      if (Number.isNaN(ms)) fail(["period", key], `"${text}" is not an ISO 8601 date`);
      // A bare end date means the whole day.
      return new Date(dateOnly && key === "end" ? ms + 86_400_000 - 1 : ms).toISOString();
    };
    mapping.period = { start: bound("start"), end: bound("end") };
    if (mapping.period.start >= mapping.period.end) {
      fail(["period", "end"], "must be after period.start");
    }
  }
  if (top.quality !== undefined) {
    const q = object(top.quality, ["quality"], [
      "min_rows",
      "min_window_coverage",
      "max_orphan_share",
      "max_unknown_state_share",
    ]);
    const num = (key: string, share: boolean) => {
      const v = q[key];
      if (v === undefined) return undefined;
      if (typeof v !== "number" || !(v >= 0) || (share && v > 1)) {
        fail(["quality", key], share ? "must be a number from 0 to 1" : "must be a number >= 0");
      }
      return v as number;
    };
    mapping.quality = {
      minRows: num("min_rows", false),
      minWindowCoverage: num("min_window_coverage", true),
      maxOrphanShare: num("max_orphan_share", true),
      maxUnknownStateShare: num("max_unknown_state_share", true),
    };
  }
  if (top.bpm !== undefined) mapping.bpm = block("bpm", top.bpm);
  if (top.catalog !== undefined) {
    const c = object(top.catalog, ["catalog"], ["file", "format", "evidence_kind"]);
    if (c.format !== undefined) oneOf(c.format, ["catalog", "format"], ["json"]);
    mapping.catalog = {
      file: str(c.file, ["catalog", "file"]),
      evidenceKind: kind(c.evidence_kind, ["catalog", "evidence_kind"]),
    };
  }
  return mapping;
}
