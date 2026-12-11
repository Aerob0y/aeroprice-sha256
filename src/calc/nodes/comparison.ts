/**
 * Version comparison (spec CALC-CMP). Node "comparison": lines up each priced
 * version against a base version, year by year, for
 *
 *   Price, Revenue                    per charge          (from `prices`)
 *   Opex, Depreciation, Revaluation,
 *   Return on capital, Tax,
 *   Revenue requirement               per end point       (from `building_blocks`)
 *
 * The base is the version's parent in the `versions` dataset; when the parent
 * is not priced (has no WACC), the nearest priced ancestor; a version with no
 * priced ancestor (Base, whose parent Actuals is not priced) is not compared.
 *
 *   Difference   = value - base value      (a missing row counts as 0)
 *   % difference = difference / base value (blank when the base value is 0)
 *
 * The blocks add to the revenue requirement in both versions, so their
 * differences add to the requirement's difference; revenue differences add
 * over charges to the change in total revenue.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { versionChain } from "../versions.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { PRICES } from "./prices.js";

export const COMPARISON = "comparison";
/** A charge basis per unit, singular. */
const PER: Record<string, string> = { passengers: "passenger", movements: "movement", mctow: "MCTOW tonne" };
const ZERO = new Decimal(0);

/** The measures, in output order, with the node column they come from and their unit. */
export const COMPARISON_MEASURES = [
  { measure: "Price", from: PRICES, item: "Charge", unit: "$ per unit of basis" },
  { measure: "Revenue", from: PRICES, item: "Charge", unit: "$000" },
  { measure: "Opex", from: BUILDING_BLOCKS, item: "End point", unit: "$000" },
  { measure: "Depreciation", from: BUILDING_BLOCKS, item: "End point", unit: "$000" },
  { measure: "Revaluation", from: BUILDING_BLOCKS, item: "End point", unit: "$000" },
  { measure: "Return on capital", from: BUILDING_BLOCKS, item: "End point", unit: "$000" },
  { measure: "Tax", from: BUILDING_BLOCKS, item: "End point", unit: "$000" },
  { measure: "Revenue requirement", from: BUILDING_BLOCKS, item: "End point", unit: "$000" },
] as const;

/** For each priced version, its base: the nearest priced ancestor in `versions`. */
export function comparisonBases(versions: Table, priced: readonly string[]): [string, string][] {
  const set = new Set(priced);
  const pairs: [string, string][] = [];
  for (const v of [...priced].sort()) {
    const ancestors = versionChain(versions, v).slice(0, -1).reverse();
    const base = ancestors.find((a) => set.has(a));
    if (base !== undefined) pairs.push([v, base]);
  }
  return pairs;
}

/** The comparison rows for the given (version, base) pairs. */
export function compareVersions(prices: Table, blocks: Table, pairs: readonly (readonly [string, string])[]): Table {
  // value[measure][version][fy][item]
  const values = new Map<string, Decimal>();
  const items = new Map<string, Set<string>>(); // measure -> items
  const fys = new Set<string>();
  const key = (measure: string, version: string, fy: string, item: string) => JSON.stringify([measure, version, fy, item]);
  const tables: Record<string, Table> = { [PRICES]: prices, [BUILDING_BLOCKS]: blocks };
  for (const m of COMPARISON_MEASURES) {
    const seen = items.get(m.measure) ?? new Set<string>();
    for (const r of tables[m.from]!.rows) {
      const cell = r[m.measure];
      if (cell === null || cell === undefined) continue;
      const fy = String(r.FY);
      const item = String(r[m.item]);
      fys.add(fy);
      seen.add(item);
      const k = key(m.measure, String(r.Version), fy, item);
      values.set(k, (values.get(k) ?? ZERO).plus(String(cell)));
    }
    items.set(m.measure, seen);
  }
  // A price's unit in words from its charge's basis ("$ per passenger"), so a chart never shows "unit of basis" (GRA-009).
  const basisOf = new Map<string, string>();
  for (const r of prices.rows) if (r.Basis !== null && r.Basis !== undefined) basisOf.set(String(r.Charge), String(r.Basis));
  const unitOf = (m: (typeof COMPARISON_MEASURES)[number], item: string) => {
    if (m.measure !== "Price") return m.unit;
    const basis = basisOf.get(item);
    return basis === undefined ? m.unit : `$ per ${PER[basis.toLowerCase()] ?? basis}`;
  };
  const sortedFys = [...fys].sort();
  const rows: Table["rows"] = [];
  for (const [version, base] of pairs) {
    for (const fy of sortedFys) {
      for (const m of COMPARISON_MEASURES) {
        for (const item of [...items.get(m.measure)!].sort()) {
          const value = values.get(key(m.measure, version, fy, item));
          const baseValue = values.get(key(m.measure, base, fy, item));
          if (value === undefined && baseValue === undefined) continue;
          const v = value ?? ZERO;
          const b = baseValue ?? ZERO;
          const diff = v.minus(b);
          rows.push({
            Version: version,
            "Base version": base,
            FY: fy,
            Measure: m.measure,
            Item: item,
            Unit: unitOf(m, item),
            Value: v.toString(),
            "Base value": b.toString(),
            Difference: diff.toString(),
            "% difference": b.isZero() ? null : diff.dividedBy(b).toString(),
          });
        }
      }
    }
  }
  return {
    name: COMPARISON,
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Base version", role: "attribute", type: "string" },
      { name: "FY", role: "dimension", type: "string" },
      { name: "Measure", role: "dimension", type: "string" },
      { name: "Item", role: "dimension", type: "string" },
      { name: "Unit", role: "attribute", type: "string" },
      { name: "Value", role: "fact", type: "decimal", unit: "see Unit" },
      { name: "Base value", role: "fact", type: "decimal", unit: "see Unit" },
      { name: "Difference", role: "fact", type: "decimal", unit: "see Unit" },
      { name: "% difference", role: "fact", type: "decimal", unit: "ratio" },
    ],
    rows,
  };
}

export const comparisonNode: CalcNode = {
  id: COMPARISON,
  version: 2,
  reads: { datasets: ["versions"], settings: [], nodes: [PRICES, BUILDING_BLOCKS] },
  run({ datasets, nodes }) {
    const prices = nodes[PRICES]!;
    const priced = [...new Set(prices.rows.map((r) => String(r.Version)))];
    return compareVersions(prices, nodes[BUILDING_BLOCKS]!, comparisonBases(datasets.versions!, priced));
  },
};
