/**
 * What's in the price (spec CALC-BUP; chart C03). Node "price_build_up": splits
 * each charge's price, each year, into the building blocks of the end point it
 * recovers:
 *
 *   Part of price (block) = Price x block / Revenue requirement
 *
 * for the blocks Opex, Depreciation, Return on capital, Tax and Revaluation
 * (negative: it lowers the requirement), and Other revenue (negative, netted off: CALC-BB-002), using that year's requirement of the
 * charge's end point. The blocks add to the requirement, so the parts add to
 * the price: each part is rounded to the price's decimal places and the
 * remainder (a few units in the last place) goes on the largest part, so the
 * parts add to the price exactly. Within a pricing period the price is smoothed, so a year's
 * split shows that year's requirement mix, not what that year's costs alone
 * would charge. A year whose end point has no requirement but a price (possible
 * when the period's other years carry the cost) gives the whole price as
 * "Not split".
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { PRICES } from "./prices.js";

export const PRICE_BUILD_UP = "price_build_up";
/** Blocks in the order they stack: costs first, revaluation (below zero) last. */
export const PRICE_BLOCKS = ["Opex", "Depreciation", "Return on capital", "Tax", "Revaluation", "Other revenue"] as const;
export const NOT_SPLIT = "Not split";
const ZERO = new Decimal(0);

export const priceBuildUpNode: CalcNode = {
  id: PRICE_BUILD_UP,
  version: 2,
  reads: { datasets: [], settings: [], nodes: [PRICES, BUILDING_BLOCKS] },
  run({ nodes }) {
    const blocks = new Map<string, Table["rows"][number]>();
    for (const r of nodes[BUILDING_BLOCKS]!.rows) blocks.set(JSON.stringify([String(r.Version), String(r.FY), String(r["End point"])]), r);
    const rows: Table["rows"] = [];
    for (const p of nodes[PRICES]!.rows) {
      const price = new Decimal(String(p.Price));
      const bb = blocks.get(JSON.stringify([String(p.Version), String(p.FY), String(p.Recovers)]));
      const values = PRICE_BLOCKS.map((b) => new Decimal(String(bb?.[b] ?? 0)));
      const requirement = values.reduce((s, v) => s.plus(v), ZERO);
      let parts: { block: string; share: Decimal | null; part: Decimal }[];
      if (requirement.isZero()) {
        parts = PRICE_BLOCKS.map((block) => ({ block, share: null, part: ZERO }));
        if (!price.isZero()) parts.push({ block: NOT_SPLIT, share: null, part: price });
      } else {
        // Each part to the price's own decimal places, so the parts and the price sit on one grid and add without rounding.
        const places = price.decimalPlaces();
        parts = PRICE_BLOCKS.map((block, i) => {
          const share = values[i]!.dividedBy(requirement);
          return { block, share, part: price.times(values[i]!).dividedBy(requirement).toDecimalPlaces(places) };
        });
        // Give the remainder (a few units in the last place) to the largest part, first in block order on a tie.
        const sum = parts.reduce((s, x) => s.plus(x.part), ZERO);
        let largest = 0;
        parts.forEach((x, i) => {
          if (x.part.abs().gt(parts[largest]!.part.abs())) largest = i;
        });
        parts[largest]!.part = parts[largest]!.part.plus(price.minus(sum));
      }
      for (const x of parts) {
        rows.push({
          Version: p.Version ?? null,
          Period: p.Period ?? null,
          FY: p.FY ?? null,
          Charge: p.Charge ?? null,
          Block: x.block,
          Recovers: p.Recovers ?? null,
          Basis: p.Basis ?? null,
          "Part of price": x.part.toString(),
          "Share of requirement": x.share === null ? null : x.share.toString(),
          Price: price.toString(),
        });
      }
    }
    return {
      name: PRICE_BUILD_UP,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "Period", role: "attribute", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Charge", role: "dimension", type: "string" },
        { name: "Block", role: "dimension", type: "string" },
        { name: "Recovers", role: "attribute", type: "string" },
        { name: "Basis", role: "attribute", type: "string" },
        { name: "Part of price", role: "fact", type: "decimal", unit: "$ per unit of basis" },
        { name: "Share of requirement", role: "fact", type: "decimal", unit: "ratio" },
        // The whole price, repeated on each block's row: read it per row, never add it up.
        { name: "Price", role: "attribute", type: "decimal", unit: "$ per unit of basis" },
      ],
      rows,
    };
  },
};
