// SPDX-License-Identifier: MIT
/**
 * Whether a run is the whole export or a sample (M5-16). The demo run is the whole export.
 * A declared sample sets `extrapolated` and a 95% interval on a proportion (worst case p = 0.5).
 */

import type { SamplingNote } from "./model.ts";

export function samplingNote(input: {
  method: "full" | "random";
  size: number;
  population: number;
}): SamplingNote {
  const extrapolated = input.method !== "full" || input.size < input.population;
  const errorInterval = extrapolated && input.size > 0
    ? Math.round(1.96 * Math.sqrt(0.25 / input.size) * 1000) / 1000
    : null;
  const note = extrapolated
    ? `This run read ${input.size} of ${input.population} orders. A figure marked extrapolated ` +
      "carries a 95% interval."
    : `This run read every order in the export (${input.population}). Nothing was sampled and ` +
      "nothing is extrapolated.";
  return {
    method: input.method,
    size: input.size,
    population: input.population,
    extrapolated,
    errorInterval,
    note,
  };
}
