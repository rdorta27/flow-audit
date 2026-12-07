// SPDX-License-Identifier: MIT
/** Bundle lines are stored and not judged (M2-11). The warning says so when any exist. */

export function bundleWarning(
  orders: readonly { order: { items?: readonly { parentItem?: string }[] } }[],
): string | null {
  const n = orders.filter((entry) => entry.order.items?.some((item) => item.parentItem)).length;
  if (n === 0) return null;
  const noun = n === 1 ? "order has" : "orders have";
  return `${n} ${noun} a bundle line. Bundles are stored and not judged.`;
}
