// SPDX-License-Identifier: MIT
/**
 * The rule registry. A new rule is a new file under `domain/rules/` and one line here;
 * `runAudit` runs whatever is registered and never names a rule.
 */

import type { CorrelatedOrder, CorrelationResult } from "../correlation.ts";
import type { Catalog, Finding, ImpactConfig } from "../model.ts";
import type { OrderCharge } from "../totals.ts";
import { chargesR01, detectR01, R01_ID, R01_TITLE, R01_VERSION } from "./r01.ts";
import { chargesR02, detectR02, R02_ID, R02_TITLE, R02_VERSION } from "./r02.ts";
import { chargesR03, detectR03, R03_ID, R03_TITLE, R03_VERSION } from "./r03.ts";
import { chargesR04, detectR04, R04_ID, R04_TITLE, R04_VERSION } from "./r04.ts";
import { chargesR05, detectR05, R05_ID, R05_TITLE, R05_VERSION } from "./r05.ts";
import { chargesR06, detectR06, R06_ID, R06_TITLE, R06_VERSION } from "./r06.ts";
import {
  chargesR07,
  chargesR08,
  chargesR09,
  chargesR21,
  detectR07,
  detectR08,
  detectR09,
  detectR21,
  R07_ID,
  R07_TITLE,
  R07_VERSION,
  R08_ID,
  R08_TITLE,
  R08_VERSION,
  R09_ID,
  R09_TITLE,
  R09_VERSION,
  R21_ID,
  R21_TITLE,
  R21_VERSION,
} from "./billing.ts";
import {
  chargesNone,
  detectR10,
  detectR11,
  detectR12,
  detectR13,
  detectR14,
  detectR15,
  detectR16,
  detectR17,
  detectR18,
  detectR19,
  detectR20,
  R10_ID,
  R10_TITLE,
  R10_VERSION,
  R11_ID,
  R11_TITLE,
  R11_VERSION,
  R12_ID,
  R12_TITLE,
  R12_VERSION,
  R13_ID,
  R13_TITLE,
  R13_VERSION,
  R14_ID,
  R14_TITLE,
  R14_VERSION,
  R15_ID,
  R15_TITLE,
  R15_VERSION,
  R16_ID,
  R16_TITLE,
  R16_VERSION,
  R17_ID,
  R17_TITLE,
  R17_VERSION,
  R18_ID,
  R18_TITLE,
  R18_VERSION,
  R19_ID,
  R19_TITLE,
  R19_VERSION,
  R20_ID,
  R20_TITLE,
  R20_VERSION,
} from "./families.ts";
import { CATALOG_ID, CATALOG_TITLE, CATALOG_VERSION, chargesCatalog, detectCatalog } from "./catalog.ts";

/** What a rule may read besides the orders: the whole correlation and the catalog, if any. */
export interface RuleContext {
  correlation?: CorrelationResult;
  catalog?: Catalog;
  /** The declared audited period (M5-08); absent means the span of the orders. */
  period?: { start: string; end: string };
  /**
   * False when no billing export was read. Absent means the caller did not say,
   * and a missing charge line is then taken as real.
   */
  billingRead?: boolean;
}

export interface Rule {
  /** For example `R04`. */
  id: string;
  /** The name of the rule, the same as its finding's title. */
  title: string;
  /** For example `R04@2`; changes whenever the rule's logic or formula changes. */
  version: string;
  /**
   * Null when the rule finds nothing. A catalog rule may return several findings
   * (one per check). `charges` is called once for the rule, not once per finding.
   */
  detect(
    orders: readonly CorrelatedOrder[],
    config: ImpactConfig,
    context?: RuleContext,
  ): Finding | readonly Finding[] | null;
  /** What the rule charges to each order, so the net total can count an order once (M4-05). */
  charges(
    orders: readonly CorrelatedOrder[],
    config: ImpactConfig,
    context?: RuleContext,
  ): OrderCharge[];
}

export const RULES: readonly Rule[] = [
  { id: R01_ID, title: R01_TITLE, version: R01_VERSION, detect: detectR01, charges: chargesR01 },
  { id: R02_ID, title: R02_TITLE, version: R02_VERSION, detect: detectR02, charges: chargesR02 },
  { id: R03_ID, title: R03_TITLE, version: R03_VERSION, detect: detectR03, charges: chargesR03 },
  { id: R04_ID, title: R04_TITLE, version: R04_VERSION, detect: detectR04, charges: chargesR04 },
  { id: R05_ID, title: R05_TITLE, version: R05_VERSION, detect: detectR05, charges: chargesR05 },
  { id: R06_ID, title: R06_TITLE, version: R06_VERSION, detect: detectR06, charges: chargesR06 },
  { id: R07_ID, title: R07_TITLE, version: R07_VERSION, detect: detectR07, charges: chargesR07 },
  { id: R08_ID, title: R08_TITLE, version: R08_VERSION, detect: detectR08, charges: chargesR08 },
  { id: R09_ID, title: R09_TITLE, version: R09_VERSION, detect: detectR09, charges: chargesR09 },
  { id: R10_ID, title: R10_TITLE, version: R10_VERSION, detect: detectR10, charges: chargesNone },
  { id: R11_ID, title: R11_TITLE, version: R11_VERSION, detect: detectR11, charges: chargesNone },
  { id: R12_ID, title: R12_TITLE, version: R12_VERSION, detect: detectR12, charges: chargesNone },
  { id: R13_ID, title: R13_TITLE, version: R13_VERSION, detect: detectR13, charges: chargesNone },
  { id: R14_ID, title: R14_TITLE, version: R14_VERSION, detect: detectR14, charges: chargesNone },
  { id: R15_ID, title: R15_TITLE, version: R15_VERSION, detect: detectR15, charges: chargesNone },
  { id: R16_ID, title: R16_TITLE, version: R16_VERSION, detect: detectR16, charges: chargesNone },
  { id: R17_ID, title: R17_TITLE, version: R17_VERSION, detect: detectR17, charges: chargesNone },
  { id: R18_ID, title: R18_TITLE, version: R18_VERSION, detect: detectR18, charges: chargesNone },
  { id: R19_ID, title: R19_TITLE, version: R19_VERSION, detect: detectR19, charges: chargesNone },
  { id: R20_ID, title: R20_TITLE, version: R20_VERSION, detect: detectR20, charges: chargesNone },
  { id: R21_ID, title: R21_TITLE, version: R21_VERSION, detect: detectR21, charges: chargesR21 },
  { id: CATALOG_ID, title: CATALOG_TITLE, version: CATALOG_VERSION, detect: detectCatalog, charges: chargesCatalog },
];
