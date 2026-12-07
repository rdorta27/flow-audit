# Changelog

Version numbers mark progress towards a milestone (`0.4.0` Demo 1, `0.5.0` Client-ready,
`0.6.0` Order-to-cash); they are not semver. `core` and `site` share the number of each
release.

## 0.5.5 — 2026-11-12

Candidate for Order-to-cash. The engine reads a billing export and reports the patterns beyond activation. Their hours stay out of the labelled total (977.6 h gross, 925.9 h net). Tagged as a candidate; `0.6.0` holds its corrections. The site's sixth-system journey (S-21) and the comprehension test (S-23) are still open.

- A fifth export, `billing.jsonl` (9,661 charges on the demo): when billing started, credits and an equipment line. No amounts (M6-04, M1-06). The mapping has a `billing` block. A missing export does not count as "activated but not billed".
- R06 stuck order (50) and R07 activated but not billed (40, days apart from hours). Also R08 billing before activation (10), R09 credit on a failed activation (15) and R21 equipment with no charge line (10) (M3-10, M3-11).
- Activation, BPM and ordering families R10 to R20, and catalog hygiene C01 to C05 in its own section of the report. On the demo, R10 is 300, R11 is 430, R12 is 20, R17 is 2; the others find nothing in this dataset (M3-12 to M3-15).
- A service order keeps every item. R02 counts an order once when one of several items lacks the attribute. A bundle line is stored and the report says it is not judged (M2-11). An unconfirmed R02 requirement is `to_validate` and stays out of the total; the demo confirms it, so R02 stays 4,167 orders and 347.3 h (M3-16). R01 still reports what it left out when every failure is excluded (M3-17). R01 is `R01@2` and R02 is `R02@2`.
- The report lists every order a finding names, and the drawing of one order is still ORD-1005 (M4-08). `manifest.json` hashes the files that were written; a signature is added only when `FLOW_AUDIT_SIGN_KEY` is already permitted. Every report says whether the run was a full read or a sample (M5-16).
- The how-to page, in English, Spanish and Portuguese, names `billing.jsonl` and the 9,661 rows the demo read (M5-17).

## 0.5.1 — 2026-11-04

A report nobody can dismantle.

- Every finding in `findings.json` names every affected order in `affected_order_refs`. `deno task diff` and `findings.csv` use it, so a comparison sees every order that entered or left, and the R05 rows add up to the finding's hours (M5-20).
- `report.html` has a Data quality section: verdict, every system's records, dates, window covered, orphans and unknown states, failures and warnings, and a note when the gate was forced (M5-21).
- A `bpm` or `prov` block can name more files of the same system and a key to join them by (M5-24).

## 0.5.0 — 2026-11-04

Client-ready. The release holds only the corrections from the author's review of the 0.4.5 candidate and a first read of the report (comprehension round 1). The round with outside readers was dropped by decision.

- The report's cover and assumptions table state the audited period, how many records were removed and that the hours were not rescaled (M5-19).
- A normal run prints one line on the assumptions and where their table is; `--quiet` prints one line, the result (M5-22).
- `--redact` no longer leaves the raw order id in the report's SVG ids; a test checks stdout, stderr and the report (M5-23).
- `deno task audit --help` opens with a quick start and groups options by task; `explain`, `read` and `dataset` answer `--help`.

## 0.4.5 — 2026-11-04

Candidate for Client-ready. The file audit is checked as one command, the report draws ORD-1005, and it measures waiting time per stage. The site shows that run. A later review and a comprehension test remain before 0.5.0.

- The example order in the report is ORD-1005 (M4-11).
- Measured waiting per stage: median and 90th percentile of work, wait, queue and gap. On the demo files the stage with the most waiting is the process orchestrator's expired timer (M4-10).
- `deno task audit --dataset data/demo --out out` matches the planted order counts (M5-06).
- `deno task test` now allows reading `FLOW_AUDIT_HOME` and `FLOW_AUDIT_REDACT_SECRET`, which the in-process CLI tests read; before, 12 of 296 tests failed under the task.
- The site's example page, journey and landing excerpt come from the engine's files (S-06, S-13, S-26). A five-minute presentation lives in the site (S-27).

## 0.4.4 — 2026-11-04

Fourth step to 0.5.0: assumptions in plain sight and a report that can be defended.

- Assumptions table and before-and-after (M4-09): `findings/2` adds `assumptions[]` (every
  rate with value, source, owner and date), a per-finding scenario ("if the cause is fixed")
  and `rules[]` that tells "nothing found" from "not evaluable". Every hour in the report links
  to its assumption.
- Rates may be a range `{low, base, high}`; the report shows the range next to the estimate
  and a sensitivity table (M5-07). A cover says what was audited, what was not, and how sure
  each finding is (M5-13).
- `deno task diff a b` compares two audits: orders that enter or leave, then the estimate
  (M5-14). `findings.csv` with every audit (M5-09). `--engagement` / `FLOW_AUDIT_HOME` keeps
  a client's files outside the repository (M5-11). `--redact` pseudonymises ids in the
  outputs and writes the table apart (M5-12).
- Child BPM processes count once; timestamps in local time keep their original text;
  thresholds in business hours with a calendar; a declared period removes records outside it
  (M2-10, M5-08).
- Independent validation: 41 hand-labelled orders, fault injection (dropping 10% of
  activations now trips the gate) and property tests; 5,000 orders take about 1 s (M6-02).
- Site: one pass that removes repeated blocks, labels and decoration in three languages.

## 0.4.3 — 2026-11-04

Third step to 0.5.0: the fifth rule, a fuller BPM model and amendments.

- R03 (BPM timer expires without compensation) runs from files: 150 expired timers, 100
  recovered by a human task, 50 stuck, 317.0 h. With a snapshot instead of a history it is
  reported as `suspected`. What counts as compensation is declared in the config (M3-07).
  R01–R04 now add up to 977.6 h gross, 925.9 h net (orders with several findings count
  once); R05 stays apart.
- BPM model v2: typed timers, incidents, task identity, parent process, claim time; a
  `queue` segment separates waiting for a person from work (M2-10, partial).
- Multi-line orders and amendments: offer, spec and action per item, bundles, `replaces`
  and `supersededBy`. An amendment is not a duplicate (R04) and not a missing link (R05); the
  demo gained one amendment, and R04 stays at 20 orders (M2-08).
- Site: who uses Flow Audit and when it helps (S-04).
- Orders lead, hours follow (D-23): the report, the terminal and the site open with how many
  orders have a problem, the proof and the cause; hours are an estimate shown next to the
  example assumptions behind them, and measured waiting time is shown apart.

## 0.4.2 — 2026-11-04

Second step to 0.5.0: four findings, a gate and a report that explains itself.

- R01 (activation fails and nobody retries, 400 orders, 283.3 h), R02 (missing catalog
  attribute forces a manual task, 4,167 orders, 347.3 h) and R05 (no end-to-end id, 300 weak
  links, 225 h, shown apart from the total) run from files; on the stub R01, R04 and R05
  run and R02 does not, because the stub serves no catalog or process tasks. Error
  classes, maintenance windows and old pending attempts keep R01 from counting failures
  nobody should retry (M3-03, M3-04, M3-05, M3-09).
- A data-quality gate runs before the rules: time range, repeats, orphans and unknown states
  per system; below the thresholds `audit` exits 3, `--force` runs anyway, and a rule whose
  system is thin is reported as not evaluated, never as zero findings. `--check` runs only
  read, mapping and gate (M5-10).
- Named time zones in the mapping, an optional period and a warning when ranges do not
  overlap (M5-08, partial).
- The terminal says what it does: one line per stage, errors with what, where and what to
  do next, messages in one table (M5-18).
- The report opens with a plain first screen, a how-to-read box, every finding in one fixed
  order, a drawing of an example order and a glossary (M4-07).

## 0.4.1 — 2026-11-03

First step to 0.5.0: the engine reads files.

- `deno task audit --dataset <dir>` reads `catalog.json`, `oms_orders.csv`,
  `bpm_history.jsonl` and `provisioning.jsonl` with our own CSV reader (M5-02); the counts
  equal `expected.json` and R04 gives the same finding as on the stub. The 300 attempts
  without a service order are placed by terminal serial (inferred).
- A mapping file (`mapping.json`, `--mapping`) turns another export's column names, states,
  dates, delimiters and ids into the canonical model; an unknown state fails by name; a
  coverage line is printed per file; client mappings are ignored by git (M5-05).
- The site gained automatic page checks (S-19): overflow, tiny text, translations, links.

## 0.4.0 — 2026-11-03 · Demo 1

Milestone Demo 1 is closed: the engine, not a mock, reads the simulated TMF server, joins
the records, runs R04 and writes `findings.json` and a self-contained `report.html` with
the finding's evidence, the story of one order, its cost next to its formula and the net
total (R04@2: 20 orders, 30 h). The engine is unchanged since 0.3.6; this release
holds the corrections from the review.

Flow Audit now reports hours, not money, everywhere (D-21). The USD rates (loaded hour,
duplicate activation, ARPU) were example assumptions with no source. `config.json` keeps only
minute rates; the `findings/1` cost block is hours only (`hours_month`, terms in hours; no
`amount`, `currency` or `revenue_at_risk`); net totals and the overlap tie-break use hours;
the HTML report and `deno task explain` show hours. R04 drops its duplicate-activation term
(it was money-only) and keeps `reached_activation` and `activation_attempts` as counts. The
CLI line is `R04@2 · 20 orders · 30 h`. Demo figures: R01 283.3 h, R02 347.3 h, R03 317 h,
R04 30 h, R05 225 h apart; R01 to R04 977.6 h.

The site ships the same number:
- the journey now shows how Flow Audit works: after the order's trip, four steps gather
  the notes, join them by number, lay them on a timeline and run the rules with their cost;
- each trip step says what that system knows; status badges and dimming left the journey;
- a plain lead and a help answer on new, solid systems;
- the journey drawing was polished (notes fit their boxes, the gap label stays in view);
- the published engine report is the one written by engine 0.4.0.

## 0.3.6 — 2026-11-03

The Demo 1 candidate. The engine is unchanged in behaviour; the docs and the site now say
what is real.

- README: a "Real, simulated, missing" table; the project is an open-source (MIT) technical
  demo with no commercial offer; AGENTS.md describes the engine as it is (M5-04).
- The site ships the same number: an honest landing with measured (R04) and projected
  findings apart and no sales wording (S-15); a short landing with Systems, Status and Help
  pages and a sticky menu (S-17); the report and `findings.json` written by engine 0.3.6
  from the simulated server, published next to the target-design demo (M5-04).

## 0.3.5 — 2026-11-03

- R04@2 (M3-08): counts extra service orders per item and classifies the cause
  (`retry_new_order`, `parallel_duplicate`, `needs_review`); `breakdown` in the report. The
  cost is unchanged (USD 1,590).
- BPM evidence contract (M2-09) in `data-model.md`, with a shape test over the demo export.

The site ships the same number: measured contrast and larger diagram text (S-16), the demo
report as one card per problem in the `findings/1` shape (S-05), and R05 kept out of the
total (D-11): USD 44,233 a month for R01 to R04, R05 shown apart.

## 0.3.4 — 2026-11-03

- The story of one order in plain language (`journeys[].story`, M4-04), in the HTML report and
  in `deno task explain --order <ref>`.
- Net total: each order counted once, with the overlaps listed (M4-05).
- Derived order state and a `disagrees` flag (M2-06); optional fields on activation attempts
  (M2-07).
- The dataset's triple duplicate moved from ORD-1005 to ORD-1017.

## 0.3.3 — 2026-11-03

- `deno task audit --source stub --out out` writes `findings.json` and a self-contained
  `report.html` (M4-02, M4-03); goldens in `tests/golden/`.
- Unknown TMF states read as `UNMAPPED` and keep `rawState`; `REJECTED` is apart from
  `FAILED` (M2-05).
- Dataset v2 (M6-01): healthy noise, a second offer version that carries
  `capacity_profile`, permanent errors and replaced orders. R02 now touches 4,167 orders
  (347 h, USD 15,626); the demo total is USD 54,358 and 1,202.6 h. R04 is unchanged.

## 0.3.2 — 2026-11-03

- `deno task audit --source stub` reads the TMF stub, joins the records and runs the rule
  registry (R04); exit codes 0, 1, 2 (3 reserved); `--quiet` and `--config`. `read`,
  `audit` and `explain` share the source wiring; `explain` reuses `runAudit` and is in
  English.
- The findings schema (`docs/architecture/report-schema.md`): types, a dependency-free
  validator and a serializer to snake_case keys; R04 fills its cost block.
- Every demo data file uses snake_case keys (`config.json`, `catalog.json`); the engine
  translates at the edge.
- The engine version comes from `deno.json` (`src/version.ts`).
- CI: `.github/workflows/ci.yml` runs check, test, lint and fmt on push.
- `docs/architecture/report-style.md`: the system colours shared with the site.

The site ships the same number: the order journey on the landings, plain system names, the
glossary and "the difference", status badges from `status.json`, and journey labels that fit
inside their boxes.

## 0.3.1 — 2026-11-03

A corrections release: nothing new in the engine, and the public texts now say what is true.

- Costs: one set of figures everywhere. R01 USD 12,750; R03 now has a cost (USD 14,267 plus
  USD 3,250 of revenue at risk, apart); total USD 57,482 a month. `docs/product.md` and
  `docs/architecture/rules.md` (R03's formula and `days_stuck`) agree with the site.
- CLI: `--lang` removed from `deno task audit`; the engine is English only (backlog L-01).
- Docs: the R04 figure (USD 1,590), `AGENTS.md` and the README describe what exists today;
  finished cards moved to the planning notes.

- Docs: R04's Demo 1 cost is USD 1,590 (decision (b): duplicate activations counted from the
  correlated activations) in `docs/architecture/rules.md` and the backlog; USD 1,350 is only
  the figure for a source without activations. `AGENTS.md` and the README describe what
  exists today (three readers, correlation, R04).
- Planning: finished cards moved to the planning notes, one file per milestone (`m0-log.md` is
  now `done/m0.md`; links in `THIRD-PARTY.md` and ADR 0003 updated); the backlog keeps only
  pending work, with full cards, a "Start here" section for newcomers and rules for working
  a card in parallel. R03 and BPM file ingest move to Client-ready (D-05).

## 0.3.0 — 2026-11-03

Milestones M1 (the readers) and M2 (join and time classification) are closed and the first rule runs: R04 finds the 20 duplicated orders and prices them at USD 1,590.

- M3-02: `src/domain/rules/r04.ts` detects service orders duplicated over one product order
  item (`R04@1`), skips cancelled ones, derives severity from impact and prices the cleanup
  and duplicate activations from `ImpactConfig`. `deno task explain` writes a self-contained
  page that follows one duplicated order through read, join, rule and cost.
- M2-02: `src/domain/correlation.ts` joins service orders, processes and activation attempts
  to their orders, with a confidence per link (`explicit`, `inferred`, `ambiguous`,
  `missing`, `conflicting`) and the unresolved records kept apart. `tmf_mapping.ts` maps TMF
  records to the canonical model and translates states. `deno task read` prints how sure each
  join is.
- M2-03: tests for orphans, conflicting references, duplicate ids, inference by terminal
  serial and input-order independence, on small cases and at full size.
- M2-04: `src/domain/segments.ts` classifies an order's time as work, wait or gap, and
  refuses snapshot evidence with a reason.

- M1-05b: `src/adapters/ingest/tmf640_source.ts` reads provisioning activation attempts. An
  attempt with no link to its service order is kept, not rejected: that gap is what R05
  reports. `deno task read` now also counts activations and the unlinked ones.

- M1-02: every record carries `provenance` (its id in the source, the endpoint read, when it
  was read and whether the source labels itself simulated), so a finding can point at its
  proof. Read time is the observation time, taken per page from an injectable clock.

- `deno task read`: reads product orders and service orders from a TMF source and prints
  counts, including how many product orders have more than one service order. A data check,
  not an audit.

- M1-01: `src/adapters/ingest/` reads TMF622 product orders over HTTP as an `EvidenceSource`:
  `GET` only, paginated, bearer token and limits from environment variables
  (`FLOW_AUDIT_TMF_*`), clear errors for HTTP failures, bad bodies, timeouts and
  cancellation. Tests run with no network and once against the stub.

## 0.2.0 — 2026-10-29

Closes milestone M0 ([ADR 0003](docs/decisions/0003-tmf-stub-as-primary-source-and-typescript-adapters.md)):
the sources are validated and the decision is recorded. The primary source for
development, tests and the public demo is the TMF stub in `src/stub/` over the synthetic
dataset, labelled simulated; bss-oss-rust stays an optional, local-only dialect check
(M1-04) and its unresolved license does not block the demo; Openslice moves to Later. No
ingest adapter, rule or generated report yet — that is M1 onward.

### Added

- `deno task stub` (M0-11): the synthetic dataset served as read-only, standard-TMF-shaped
  APIs — `productOrder`, `serviceOrder` and `serviceActivation` on loopback — with
  `offset`/`limit` pagination, `X-Total-Count`, a `?state` filter, JSON error bodies, 405
  on any non-GET method and an optional bearer check (`STUB_BEARER_TOKEN`); every response
  is marked `X-Flow-Audit-Source: simulated`. The stub lives in `src/stub/` (the domain
  imports nothing from it), reads `data/demo/` with domain types, and serves each
  resource's state at the end of the dataset window, derived from the exports; the event
  history stays in the file exports. The R04 duplicate cohort is visible as two service
  orders over one product order item, and the weak-link attempts (R05) as activations
  with no service order.
- ADR 0003: the TMF stub is the primary source; adapters in TypeScript.

### Changed

- The plan moves from six phases to milestones M0–M5 (in the planning notes):
  validate one integration candidate, one read-only adapter, correlation, one rule, one report.
- Status lines in README, AGENTS and docs now name the version and milestone.
- This version is declared English only; Spanish and Portuguese output are deferred.
- The README reports M0 progress: bss-oss-rust was tested locally (M0-02, M0-03, M0-04,
  M0-09) and its contract is too weak to be the primary source. The primary source is
  a TMF stub in this repository over the synthetic dataset, in the standard TMF shape
  and labelled simulated (M0-11); bss-oss-rust stays an optional local dialect check and
  Openslice moves to later. The engine itself is unchanged.
- Milestone M0 is closed; M1 starts: the first read-only adapter over the stub.

## 0.1.0 — 2026-10-28

Baseline before milestone M0. Old tags `0.1.0` and `0.2.0` were removed; this release
replaces them and is aligned with `site` 0.1.0.

### Added

- Deterministic Ortelis dataset: 5,000 orders in a fixed September 2026 window.
- Versioned exports in `data/demo/`: catalog, OMS, BPM, provisioning, config and expected numbers.
- `deno task dataset` regenerates the dataset from a fixed seed.
- Invariant suite covering the data-model rules and the five defect cohorts.
- Deno toolchain pinned in `mise.toml`, with `check`, `test` and `audit` tasks.
- Hexagonal skeleton: `domain`, `ports`, `adapters`, `app` and `cli`.
- Canonical model types: events, catalog, orders, journeys, impact and findings.
- Boundary test that keeps `domain/` free of I/O and the project free of runtime dependencies.
- Walking-skeleton CLI that exits with code 2 and a clear message when no evidence source exists.
- ADR 0002: hexagonal layout and the dependency rule.
- Product definition: problem, buyer, scope, demo, success criteria.
- Architecture overview: local-first CLI, pipeline, stack, limits.
- Data model: catalog, orders, events, correlation and impact.
- Rule catalogue R01–R05 with signal, evidence and impact formula.
- ADR 0001: local-first CLI with a static report.
- MVP requirements R1–R6 and non-functional requirements.
- BSS order-flow glossary.

### Changed

- README now states the phase and what runs today (nothing).
- Renamed the product to Flow Audit.
- Renumbered the roadmap: architecture and model (1), dataset (2), site (3), ingest (4),
  rules (5), report and publish (6).
- Aligned the demo order and the R04 signal with the generated dataset.
