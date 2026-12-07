# 0007 — Versions mark milestones, not semver

- Date: 2026-11-03
- Status: Accepted (from planning decisions D-16, D-20 and D-22)

## Context

There are no users depending on a stable interface yet, and the useful question for a reader is how far the project is from the next milestone.

## Decision

Flow Audit does not use semantic versioning. A version marks progress towards a milestone: `0.4.0` Demo 1, `0.5.0` Client-ready, `0.6.0` Order-to-cash. A patch number such as `0.3.x` may include features. Each milestone ends with a release that holds only corrections. A candidate (such as `0.3.6`, `0.4.5` or `0.5.5`) is tagged; the next milestone release holds its corrections.

## Consequences

The changelog and the README say which milestone each version belongs to. The engine version in `deno.json` must equal `ENGINE_VERSION`, which the report prints (checked by a test).
