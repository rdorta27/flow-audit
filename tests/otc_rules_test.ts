// SPDX-License-Identifier: MIT
/**
 * Order-to-cash checks that do not need the demo files: per-item R02 (M2-11),
 * unconfirmed hours (M3-16), bundle warning, sampling (M5-16) and the manifest hash.
 */

import type { Catalog, ImpactConfig, OrderItem } from "../src/domain/model.ts";
import { bundleWarning } from "../src/domain/bundles.ts";
import { manifestText, sha256Hex, signManifest } from "../src/domain/manifest.ts";
import { groupsR04 } from "../src/domain/rules/r04.ts";
import { detectR02 } from "../src/domain/rules/r02.ts";
import { samplingNote } from "../src/domain/sampling.ts";
import { assert, assertEquals } from "./assert.ts";
import { at, config, HOUR, order, process, so, T0, world } from "./rules_fixture.ts";

const attr = (name: string) => ({
  name,
  type: "string" as const,
  required: true,
  usedBy: ["PROV" as const],
});

function catalog(): Catalog {
  return {
    specs: [
      {
        specId: "SPEC-OK",
        name: "complete",
        serviceType: "x",
        attributes: [attr("terminal_model"), attr("capacity_profile")],
      },
      {
        specId: "SPEC-GAP",
        name: "gap",
        serviceType: "x",
        attributes: [attr("terminal_model")],
      },
    ],
    offers: [{
      offerId: "OFFER-1",
      name: "offer",
      family: "f",
      status: "active",
      versions: [{
        version: "v1",
        validFrom: "2026-01-01T00:00:00.000Z",
        validTo: null,
        priceUsd: 0,
        specId: "SPEC-OK",
      }],
    }],
  };
}

const human = [{ name: "capacity_check", actor: "human" as const }];
const line = (itemRef: string, specId: string): OrderItem => ({
  itemRef,
  offerId: "OFFER-1",
  specId,
  action: "add",
});

Deno.test("R02 on a two-item order counts the line that lacks the attribute", () => {
  const result = world({
    orders: [order("O1", { items: [line("O1-1", "SPEC-OK"), line("O1-2", "SPEC-GAP")] })],
    serviceOrders: [so("S1", "O1")],
    processes: [process("P1", "S1", human)],
    attempts: [],
  });
  const finding = detectR02(result.orders, config, { catalog: catalog() })!;
  assertEquals(finding.affectedOrders, 1);
  const note = finding.evidence[0]?.note ?? "";
  assert(note.includes("SPEC-GAP"));
  assert(!note.includes("SPEC-OK"));
});

Deno.test("R02 without confirmation is to_validate, at the low rate, outside the total", () => {
  const cfg: ImpactConfig = structuredClone(config);
  cfg.rules!.r02!.activationRequirements[0].confirmed = false;
  const result = world({
    orders: [order("O1")],
    serviceOrders: [so("S1", "O1")],
    processes: [process("P1", "S1", human)],
    attempts: [],
  });
  const finding = detectR02(result.orders, cfg, {
    catalog: {
      specs: [{
        specId: "SPEC-1",
        name: "spec",
        serviceType: "x",
        attributes: [attr("terminal_model")],
      }],
      offers: catalog().offers.map((offer) => ({
        ...offer,
        versions: [{ ...offer.versions[0], specId: "SPEC-1" }],
      })),
    },
  })!;
  assertEquals(finding.status, "to_validate");
  assertEquals(finding.inTotal, false);
  assert(Math.abs(finding.cost.hoursMonth - 3 / 60) < 1e-9);
});

Deno.test("a service order with two item refs is grouped under both", () => {
  const entry = world({
    orders: [order("O1")],
    serviceOrders: [
      so("S1", "O1", { itemRefs: ["I1", "I2"], productOrderItemRef: "I1" }),
      so("S2", "O1", {
        itemRefs: ["I1", "I2"],
        productOrderItemRef: "I1",
        createdAt: at(T0 + HOUR),
      }),
    ],
    attempts: [],
  }).orders[0];
  assertEquals(groupsR04(entry).map((group) => group.item).sort(), ["I1", "I2"]);
});

Deno.test("a bundle line is stored and the warning says it is not judged", () => {
  assertEquals(bundleWarning([{ order: { items: [line("A", "SPEC-OK")] } }]), null);
  const parent = { ...line("A", "SPEC-OK"), parentItem: "BUNDLE" };
  assertEquals(
    bundleWarning([{ order: { items: [parent] } }]),
    "1 order has a bundle line. Bundles are stored and not judged.",
  );
});

Deno.test("a declared sample is extrapolated and a full export is not", () => {
  const full = samplingNote({ method: "full", size: 10, population: 10 });
  assertEquals(full.extrapolated, false);
  assertEquals(full.errorInterval, null);
  const sample = samplingNote({ method: "random", size: 100, population: 1000 });
  assertEquals(sample.extrapolated, true);
  assertEquals(sample.errorInterval, Math.round(1.96 * Math.sqrt(0.25 / 100) * 1000) / 1000);
});

Deno.test("the manifest hash is stable and the signature follows the key", async () => {
  const digest = await sha256Hex(new TextEncoder().encode("abc"));
  assertEquals(digest, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const text = manifestText({
    schema: "manifest/1",
    run_id: "run",
    engine_version: "0.5.5",
    files: [{ name: "findings.json", sha256: digest }],
    inputs: [],
    sampling: null,
  });
  const signed = await signManifest(text, "secret");
  assertEquals(signed, await signManifest(text, "secret"));
  assert(signed !== await signManifest(text, "other"));
  assertEquals(signed.length, 64);
});
