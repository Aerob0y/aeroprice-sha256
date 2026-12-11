/**
 * The tab bar's sections (UI-001): the model read left to right, inputs, then how costs are allocated, then pricing,
 * with the app pages (Data, Saved charts, Settings, Audit) on the right. Each section's tabs sit on a second row, so
 * every tab is reachable at 1024 px without scrolling sideways. Pure, so the order can be tested.
 */

export interface TabSection {
  name: "Inputs" | "Allocation" | "Pricing";
  /** Result node ids, in the order shown. */
  nodes: string[];
}

/** Inputs in the order a user thinks about them: traffic first, then costs, assets, then rates and shares. */
const INPUT_ORDER = ["traffic", "opex", "capex", "assets", "asset_classes", "parameters", "allocators", "other_revenue"];
/** Allocation: where costs go, and the volumes they are charged on. */
const ALLOCATION_ORDER = ["allocation", "opex_forecast", "allocated:opex", "allocated:capex", "allocated:other_revenue", "charge_volumes"];
/**
 * Pricing: the asset base, the building blocks and the price, in the order they flow. Result nodes not named
 * anywhere (new ones, e.g. from the pricing and chart lanes) go here, after these, in name order.
 */
const PRICING_ORDER = [
  "asset_roll",
  "allocated:asset_roll",
  "building_blocks",
  "periods",
  "prices",
  "published_charges",
  "horizon_checks",
  "price_build_up",
  "average_price",
  "price_path",
  "confirmation",
  "comparison",
  "cpi_index",
  "opex_share",
  "opex_per_passenger",
];

/** Nodes that are never a tab of their own. */
const HIDDEN = new Set(["timegrid"]);

const rank = (order: string[], id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
const byOrder = (order: string[]) => (a: string, b: string) => rank(order, a) - rank(order, b) || (a < b ? -1 : a > b ? 1 : 0);

export function sectionOf(node: string): TabSection["name"] {
  if (node.startsWith("input:")) return "Inputs";
  if (ALLOCATION_ORDER.includes(node) || (node.startsWith("allocated:") && !PRICING_ORDER.includes(node))) return "Allocation";
  return "Pricing";
}

/** The result nodes grouped into sections, each in its reading order. Empty sections are left out. */
export function tabSections(nodes: string[]): TabSection[] {
  const shown = nodes.filter((n) => !HIDDEN.has(n));
  const pick = (name: TabSection["name"]) => shown.filter((n) => sectionOf(n) === name);
  const sections: TabSection[] = [
    { name: "Inputs", nodes: pick("Inputs").sort((a, b) => byOrder(INPUT_ORDER)(a.slice(6), b.slice(6))) },
    { name: "Allocation", nodes: pick("Allocation").sort(byOrder(ALLOCATION_ORDER)) },
    { name: "Pricing", nodes: pick("Pricing").sort(byOrder(PRICING_ORDER)) },
  ];
  return sections.filter((s) => s.nodes.length);
}
