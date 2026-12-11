/**
 * Published charges (spec CALC-PUB). Node "published_charges": the charge an airline sees, assembled as the
 * sum of several priced charges of the same Basis, e.g. a domestic jet passenger pays the terminal passenger
 * charge plus each per-passenger levy. The optional `published_charges` dataset lists, for each published
 * charge, its component charges (one row per component):
 *
 *   Published charge, Charge
 *   Domestic jet passenger charge, Domestic jet passenger
 *   Domestic jet passenger charge, Baggage development levy
 *
 *   Price = sum of the components' prices in that version and year ($ per unit of basis)
 *
 * A year is shown when any component is priced in it; a component with no price that year (outside its own
 * periods) adds 0. End points no charge recovers (the non-aeronautical sink) have no price, so they never
 * reach this result.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { PRICES } from "./prices.js";

export const PUBLISHED_CHARGES = "published_charges";
const ZERO = new Decimal(0);

export const publishedChargesNode: CalcNode = {
  id: PUBLISHED_CHARGES,
  version: 1,
  reads: { datasets: ["published_charges"], settings: [], nodes: [PRICES] },
  run({ datasets, nodes }) {
    const prices = nodes[PRICES]!.rows;
    const basisOf = new Map<string, string>();
    const price = new Map<string, Decimal>();
    for (const r of prices) {
      basisOf.set(String(r.Charge), String(r.Basis));
      price.set(JSON.stringify([r.Version, r.FY, r.Charge]), new Decimal(String(r.Price)));
    }
    const parts = new Map<string, string[]>();
    for (const r of datasets.published_charges!.rows) {
      const name = String(r["Published charge"] ?? "").trim();
      const charge = String(r.Charge ?? "").trim();
      if (name === "" || charge === "") throw new Error("published_charges: every row needs a Published charge and a Charge");
      const list = parts.get(name) ?? [];
      if (list.includes(charge)) throw new Error(`published_charges: "${name}" lists "${charge}" twice`);
      parts.set(name, [...list, charge]);
    }
    const rows: Table["rows"] = [];
    const keys = [...new Set(prices.map((r) => JSON.stringify([r.Version, r.FY])))].sort();
    for (const name of [...parts.keys()].sort()) {
      const list = [...parts.get(name)!].sort();
      for (const c of list) if (!basisOf.has(c)) throw new Error(`published_charges: "${name}" includes "${c}", which is not a priced charge`);
      const bases = new Set(list.map((c) => basisOf.get(c)!));
      if (bases.size > 1) throw new Error(`published_charges: "${name}" adds charges on different bases (${[...bases].sort().join(", ")})`);
      for (const k of keys) {
        const [version, fy] = JSON.parse(k) as [string, string];
        const found = list.map((c) => price.get(JSON.stringify([version, fy, c])));
        if (found.every((p) => p === undefined)) continue;
        rows.push({
          Version: version,
          FY: fy,
          "Published charge": name,
          Basis: [...bases][0]!,
          Components: list.join(" + "),
          Price: found.reduce<Decimal>((s, p) => s.plus(p ?? ZERO), ZERO).toString(),
        });
      }
    }
    return {
      name: PUBLISHED_CHARGES,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Published charge", role: "dimension", type: "string" },
        { name: "Basis", role: "attribute", type: "string" },
        { name: "Components", role: "attribute", type: "string" },
        { name: "Price", role: "fact", type: "decimal", unit: "$ per unit of basis" },
      ],
      rows,
    };
  },
};
