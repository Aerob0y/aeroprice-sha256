/**
 * Opex measures for charts (spec CALC-OPX). "Priced" opex is allocated opex whose end point is recovered by at
 * least one charge (a `Recovers` value in the `charges` dataset).
 *
 * Node "opex_share", by version, year and Division:
 *   Total opex   = sum of input:opex Amount
 *   Priced opex  = sum of allocated:opex Amount over priced end points
 *   Priced share = Priced opex / Total opex (blank when Total opex is zero)
 *
 * Node "opex_per_passenger", by priced version (those in cpi_index) and year:
 *   Priced opex                   = sum over divisions of opex_share Priced opex ($000)
 *   Passengers                    = sum of input:traffic Passengers
 *   Opex per passenger            = 1000 x Priced opex / Passengers ($; blank with no passengers)
 *   Opex per passenger (real)     = Opex per passenger / CPI index (first-year $)
 *   Priced opex (real)            = Priced opex / CPI index (first-year $000)
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { allocatedId } from "./allocation.js";
import { CPI_INDEX } from "./cpiIndex.js";
import { inputNodeId } from "./inputs.js";

export const OPEX_SHARE = "opex_share";
export const OPEX_PER_PASSENGER = "opex_per_passenger";
const ZERO = new Decimal(0);
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** The end points recovered by at least one charge. */
export function pricedEndPointSet(charges: Table): Set<string> {
  return new Set(charges.rows.map((r) => str(r.Recovers)).filter((v): v is string => v !== null));
}

export const opexShareNode: CalcNode = {
  id: OPEX_SHARE,
  version: 1,
  reads: { datasets: ["charges"], settings: [], nodes: [inputNodeId("opex"), allocatedId("opex")] },
  run({ datasets, nodes }) {
    const priced = pricedEndPointSet(datasets.charges!);
    const sums = new Map<string, { total: Decimal; priced: Decimal }>();
    const at = (r: Table["rows"][number]) => {
      const key = JSON.stringify([str(r.Version), str(r.FY), str(r.Division)]);
      const s = sums.get(key) ?? { total: ZERO, priced: ZERO };
      sums.set(key, s);
      return s;
    };
    for (const r of nodes[inputNodeId("opex")]!.rows) if (r.Amount !== null && r.Amount !== undefined) at(r).total = at(r).total.plus(String(r.Amount));
    for (const r of nodes[allocatedId("opex")]!.rows) {
      if (r.Amount === null || r.Amount === undefined || !priced.has(String(r["End point"]))) continue;
      at(r).priced = at(r).priced.plus(String(r.Amount));
    }
    const rows: Table["rows"] = [...sums.keys()].sort().map((key) => {
      const [version, fy, division] = JSON.parse(key) as [string | null, string | null, string | null];
      const s = sums.get(key)!;
      return {
        Version: version,
        FY: fy,
        Division: division,
        "Total opex": s.total.toString(),
        "Priced opex": s.priced.toString(),
        "Priced share": s.total.isZero() ? null : s.priced.dividedBy(s.total).toString(),
      };
    });
    return {
      name: OPEX_SHARE,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Division", role: "dimension", type: "string" },
        { name: "Total opex", role: "fact", type: "decimal", unit: "$000" },
        { name: "Priced opex", role: "fact", type: "decimal", unit: "$000" },
        { name: "Priced share", role: "fact", type: "decimal", unit: "share" },
      ],
      rows,
    };
  },
};

export const opexPerPassengerNode: CalcNode = {
  id: OPEX_PER_PASSENGER,
  version: 1,
  reads: { datasets: [], settings: [], nodes: [OPEX_SHARE, inputNodeId("traffic"), CPI_INDEX] },
  run({ nodes }) {
    const add = (m: Map<string, Decimal>, key: string, v: unknown) => {
      if (v !== null && v !== undefined) m.set(key, (m.get(key) ?? ZERO).plus(String(v)));
    };
    const key = (r: Table["rows"][number]) => JSON.stringify([str(r.Version), str(r.FY)]);
    const opex = new Map<string, Decimal>();
    for (const r of nodes[OPEX_SHARE]!.rows) add(opex, key(r), r["Priced opex"]);
    const pax = new Map<string, Decimal>();
    for (const r of nodes[inputNodeId("traffic")]!.rows) add(pax, key(r), r.Passengers);
    const rows: Table["rows"] = nodes[CPI_INDEX]!.rows.map((r) => {
      const k = key(r);
      const o = opex.get(k) ?? ZERO;
      const p = pax.get(k) ?? ZERO;
      const index = r["CPI index"] === null || r["CPI index"] === undefined ? null : new Decimal(String(r["CPI index"]));
      const perPax = p.isZero() ? null : o.times(1000).dividedBy(p);
      return {
        Version: str(r.Version),
        FY: str(r.FY),
        "Priced opex": o.toString(),
        Passengers: p.toString(),
        "CPI index": index ? index.toString() : null,
        "Opex per passenger": perPax ? perPax.toString() : null,
        "Opex per passenger (real)": perPax && index ? perPax.dividedBy(index).toString() : null,
        "Priced opex (real)": index ? o.dividedBy(index).toString() : null,
      };
    });
    return {
      name: OPEX_PER_PASSENGER,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Priced opex", role: "fact", type: "decimal", unit: "$000" },
        { name: "Passengers", role: "fact", type: "decimal", unit: "passengers" },
        { name: "CPI index", role: "fact", type: "decimal", unit: "index" },
        { name: "Opex per passenger", role: "fact", type: "decimal", unit: "$ per passenger" },
        { name: "Opex per passenger (real)", role: "fact", type: "decimal", unit: "first-year $ per passenger" },
        { name: "Priced opex (real)", role: "fact", type: "decimal", unit: "first-year $000" },
      ],
      rows,
    };
  },
};
