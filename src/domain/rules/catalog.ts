// SPDX-License-Identifier: MIT
/**
 * Catalog hygiene (M3-15), family C. Counts of offers and specs. No hours and no money.
 * One rule, several findings, so each check can be read on its own.
 */

import type { CorrelatedOrder } from "../correlation.ts";
import type { Catalog, Finding, ImpactConfig, OfferVersion } from "../model.ts";
import type { OrderCharge } from "../totals.ts";
import { buildFinding, periodEnd, periodStart } from "./build.ts";
import type { RuleContext } from "./index.ts";

export const CATALOG_ID = "C";
export const CATALOG_TITLE = "Catalog hygiene";
export const CATALOG_VERSION = "C@1";

function overlaps(a: OfferVersion, b: OfferVersion): boolean {
  const aTo = a.validTo ? Date.parse(a.validTo) : Number.POSITIVE_INFINITY;
  const bTo = b.validTo ? Date.parse(b.validTo) : Number.POSITIVE_INFINITY;
  return Date.parse(a.validFrom) < bTo && Date.parse(b.validFrom) < aTo;
}

function covers(version: OfferVersion, start: number, end: number): boolean {
  const from = Date.parse(version.validFrom);
  const to = version.validTo ? Date.parse(version.validTo) : Number.POSITIVE_INFINITY;
  return from < end && start < to;
}

export function detectCatalog(
  orders: readonly CorrelatedOrder[],
  config: ImpactConfig,
  context?: RuleContext,
): Finding[] | null {
  const catalog: Catalog | undefined = context?.catalog;
  if (!catalog) return null;
  const start = periodStart(orders, context);
  const end = periodEnd(orders, context);
  const requirements = config.rules?.r02?.activationRequirements ?? [];
  const specIds = new Set(catalog.specs.map((s) => s.specId));
  const used = new Set(catalog.offers.flatMap((o) => o.versions.map((v) => v.specId)));

  const noSpec = catalog.offers.filter((o) =>
    o.versions.some((v) => !specIds.has(v.specId))
  );
  const noOffer = catalog.specs.filter((s) => !used.has(s.specId));
  const overlap = catalog.offers.filter((o) =>
    o.versions.some((a, i) => o.versions.slice(i + 1).some((b) => overlaps(a, b)))
  );
  const stale = catalog.offers.filter((o) =>
    o.status === "active" && !o.versions.some((v) => covers(v, start, end))
  );
  const notActivatable = catalog.offers.flatMap((o) =>
    o.status === "active"
      ? o.versions.filter((v) => {
        if (!covers(v, start, end)) return false;
        const spec = catalog.specs.find((s) => s.specId === v.specId);
        if (!spec || requirements.length === 0) return false;
        return requirements.some((r) => !spec.attributes.some((a) => a.name === r.attribute));
      }).map((v) => `${o.offerId} ${v.version}`)
      : []
  );

  const finding = (
    id: string,
    title: string,
    plain: string,
    count: number,
    recommendation: string,
  ): Finding =>
    buildFinding({
      id,
      version: `${id}@1`,
      title,
      plain,
      where: "CAT",
      refs: [],
      population: orders.length,
      inTotal: false,
      hours: 0,
      formula: "count of catalog records; no hours and no money",
      termName: title,
      observed: count,
      breakdown: { count },
      recommendation,
      fix: recommendation,
      mechanism: "counted from the catalog, not from orders",
      status: "detected",
    });

  // affectedOrders is orders. Catalog counts live in the breakdown, so a spec with no
  // orders does not pretend to be an order cohort. The summary carries the count.
  const list: Finding[] = [];
  if (noSpec.length > 0) {
    list.push(finding(
      "C01",
      "Offer with no technical spec",
      `${noSpec.length} offer${noSpec.length === 1 ? "" : "s"} name a spec the catalog does not have: ${
        noSpec.map((o) => o.offerId).join(", ")
      }.`,
      noSpec.length,
      "Point each offer version at a spec that exists.",
    ));
  }
  if (noOffer.length > 0) {
    list.push(finding(
      "C02",
      "Spec with no offer",
      `${noOffer.length} spec${noOffer.length === 1 ? "" : "s"} ${
        noOffer.length === 1 ? "is" : "are"
      } not sold by any offer: ${noOffer.map((s) => s.specId).join(", ")}.`,
      noOffer.length,
      "Retire the spec or attach it to an offer.",
    ));
  }
  if (overlap.length > 0) {
    list.push(finding(
      "C03",
      "Offer versions overlap",
      `${overlap.length} offer${overlap.length === 1 ? "" : "s"} ha${
        overlap.length === 1 ? "s" : "ve"
      } two versions valid at the same time: ${overlap.map((o) => o.offerId).join(", ")}.`,
      overlap.length,
      "Make each version end when the next one starts.",
    ));
  }
  if (stale.length > 0) {
    list.push(finding(
      "C04",
      "Active offer with no version in the period",
      `${stale.length} active offer${stale.length === 1 ? "" : "s"} ha${
        stale.length === 1 ? "s" : "ve"
      } no version valid in the audited period: ${stale.map((o) => o.offerId).join(", ")}.`,
      stale.length,
      "Retire the offer or add a version that covers the period.",
    ));
  }
  if (notActivatable.length > 0) {
    list.push(finding(
      "C05",
      "Sellable offer that activation cannot complete",
      `${notActivatable.length} offer version${notActivatable.length === 1 ? "" : "s"} ${
        notActivatable.length === 1 ? "is" : "are"
      } valid in the period and the spec lacks an attribute activation requires: ${
        notActivatable.join(", ")
      }.`,
      notActivatable.length,
      "Add the missing attribute to the spec, or stop selling that version.",
    ));
  }
  return list.length > 0 ? list : null;
}

export function chargesCatalog(): OrderCharge[] {
  return [];
}
