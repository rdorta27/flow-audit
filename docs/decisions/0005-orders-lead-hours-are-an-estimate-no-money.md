# 0005 — Orders affected lead; hours are an estimate; no money

- Date: 2026-11-04
- Status: Accepted (from planning decisions D-21 and D-23)

## Context

Early versions of the site showed money: the cost of each failure, totals and revenue at risk. Those rates were example assumptions with no source. Hours of manual work replaced money, but the minutes per case behind the hours (5, 15, 45 and 90) are also example assumptions, not measured at any operator. The hours could be read as the result of the audit.

What the engine does measure is which orders have a problem, the records that prove it and the cause. Where the source keeps a history, it also measures waiting time.

## Decision

1. The report, the CLI and the site lead with the orders affected, the proof and the cause.
2. Hours appear only as an estimate, next to the assumptions behind them, and never in a headline.
3. Measured waiting time (days stuck, the wait before a retry) is shown apart from the estimate, and only when the source is a history.
4. Every figure says whether it is measured or assumed.
5. No money anywhere: no cost, no price and no revenue at risk.
6. Flow Audit finds problems; it does not claim to reduce hours. A before-and-after claim needs two real audits, before and after a fix.

## Consequences

The headline numbers are counts of orders, which a reviewer can check against the evidence. The hour estimate stays useful for sizing, and the assumptions table shows where it comes from. The minutes per case live in `data/demo/config.json`, so a user can replace them with their own.
