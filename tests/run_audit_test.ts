// SPDX-License-Identifier: MIT
import { NoEvidenceSourceError, runAudit } from "../src/app/run_audit.ts";
import { assert, assertEquals } from "./assert.ts";

const clock = { nowIso: () => "2026-09-01T00:00:00Z" };

Deno.test("audit fails with a clear message when no evidence source exists", async () => {
  let caught: unknown;
  try {
    await runAudit({}, { clock });
  } catch (error) {
    caught = error;
  }

  assert(caught instanceof NoEvidenceSourceError, "expected NoEvidenceSourceError");
  assert(
    caught.message.includes("no evidence source"),
    `message should name the missing source: ${caught.message}`,
  );
});

import { auditStub, demoConfig, stubSources } from "./stub_sources.ts";
import { EXPECTED } from "../src/dataset/generator.ts";
import { main, summaryLines } from "../src/cli/main.ts";

Deno.test("the pipeline over the stub gives R01, R04 and R05 (no catalog, so no R02)", async () => {
  const progress: string[] = [];
  const result = await runAudit({}, {
    clock,
    sources: stubSources(),
    config: demoConfig,
    onProgress: (m) => progress.push(m),
  });

  assertEquals(result.records.productOrders.length, EXPECTED.orders);
  assertEquals(result.records.serviceOrders.length, EXPECTED.service_orders);
  assertEquals(result.records.activations.length, EXPECTED.attempts);
  for (const id of ["R01", "R04", "R05"]) {
    assert(result.findings.some((f) => f.id === id), id);
  }
  for (const f of result.findings) {
    if (f.id !== "R01" && f.id !== "R04") assertEquals(f.inTotal, false, f.id);
  }
  const finding = result.findings.find((f) => f.id === "R04")!;
  assertEquals(finding.ruleVersion, "R04@2");
  assertEquals(finding.affectedOrders, EXPECTED.findings.R04.affected_orders);
  assertEquals(finding.cost.hoursMonth, 30);
  // R01 (283.3 h) + R04 (30 h); R05 (225 h) is shown apart from the total (D-11).
  assertEquals(Math.round(result.report.totals.gross.hours * 10) / 10, 313.3);
  assertEquals(result.report.run.generatedAt, "2026-09-01T00:00:00Z");
  assert(progress.some((m) => m.includes("R04@2")), "progress should name the rule");
  assert(summaryLines(result).includes("R04@2 \u00b7 20 orders \u00b7 estimate 30 h"));
});

Deno.test("the report counts links as the demo expects (300 activations without a reference)", async () => {
  const { report } = await auditStub();
  const links = report.correlation.links["attempt->service_order"];
  assertEquals(links.explicit, EXPECTED.attempts - 300);
  assertEquals(links.missing, 300);
  assertEquals(report.sources.map((s) => s.records), [
    EXPECTED.orders,
    EXPECTED.service_orders,
    EXPECTED.attempts,
  ]);
  assertEquals(report.labels.simulatedIntegration, true);
});

Deno.test("the audit is deterministic and one changed byte changes inputsHash", async () => {
  const a = await auditStub();
  const b = await auditStub();
  assertEquals(a.report, b.report);

  const sources = stubSources();
  const altered = {
    ...sources,
    activations: {
      name: sources.activations.name,
      read: async function* () {
        let first = true;
        for await (const row of sources.activations.read()) {
          if (first) {
            first = false;
            yield { ...row, value: { ...row.value, errorCode: "CHANGED" } };
          } else yield row;
        }
      },
    },
  };
  const c = await runAudit({}, { clock, sources: altered, config: demoConfig });
  assert(c.report.run.inputsHash !== a.report.run.inputsHash, "inputsHash must change");
  assertEquals(c.report.run.configHash, a.report.run.configHash);
});

Deno.test("audit with no source exits 2 with the clear message", async () => {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    assertEquals(await main([]), 2);
    assertEquals(await main(["--source", "nope"]), 2);
  } finally {
    console.error = original;
  }
  assert(lines.some((l) => l.includes("no evidence source configured")));
});
