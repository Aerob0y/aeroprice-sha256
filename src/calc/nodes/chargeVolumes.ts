/**
 * Charge volumes (spec CALC-CHG). For each charge, the traffic it would be
 * levied on: its Basis names a traffic fact (Passengers, Movements, MCTOW), and
 * every other filled attribute of the charge except Share and the pricing terms
 * (Periods, First charge year, Profile, Hold on zero, Weight) (Market, Aircraft, Weight band,
 * Time band, ...) must match the traffic row. A blank attribute means "all".
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { inputNodeId } from "./inputs.js";

export const CHARGE_VOLUMES = "charge_volumes";
/** Columns that describe how a charge is priced, not which traffic it is levied on. */
const NOT_FILTERS = new Set(["Charge", "Recovers", "Basis", "Share", "Periods", "First charge year", "Profile", "Hold on zero", "Weight"]);

export const chargeVolumesNode: CalcNode = {
  id: CHARGE_VOLUMES,
  version: 4,
  reads: { datasets: ["charges"], settings: [], nodes: [inputNodeId("traffic")] },
  run({ datasets, nodes }) {
    const charges = datasets.charges!;
    const traffic = nodes[inputNodeId("traffic")]!;
    const facts = new Set(traffic.columns.filter((c) => c.role === "fact").map((c) => c.name));
    const trafficCols = new Set(traffic.columns.map((c) => c.name));
    const versioned = trafficCols.has("Version");
    const totals = new Map<string, number>();
    for (const ch of [...charges.rows].sort((a, b) => (String(a.Charge) < String(b.Charge) ? -1 : 1))) {
      const basis = String(ch.Basis);
      if (!facts.has(basis)) throw new Error(`charges: "${String(ch.Charge)}" is charged on ${basis}, which is not a traffic fact`);
      const filters = Object.entries(ch).filter(([k, v]) => !NOT_FILTERS.has(k) && v !== null && v !== undefined);
      for (const [k] of filters) if (!trafficCols.has(k)) throw new Error(`charges: "${String(ch.Charge)}" filters on ${k}, which traffic does not have`);
      for (const t of traffic.rows) {
        if (filters.some(([k, v]) => t[k] !== v)) continue;
        const key = JSON.stringify([versioned ? t.Version : null, t.FY, ch.Charge, ch.Recovers ?? null, basis]);
        const sum = (totals.get(key) ?? 0) + Number(t[basis] ?? 0);
        if (!Number.isSafeInteger(sum)) throw new Error("charges: volume too large");
        totals.set(key, sum);
      }
    }
    const rows: Table["rows"] = [...totals.keys()].sort().map((k) => {
      const [Version, FY, Charge, Recovers, Basis] = JSON.parse(k) as (string | null)[];
      return { Version: Version ?? null, FY: FY ?? null, Charge: Charge ?? null, Recovers: Recovers ?? null, Basis: Basis ?? null, Volume: totals.get(k)! };
    });
    return {
      name: CHARGE_VOLUMES,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Charge", role: "dimension", type: "string" },
        { name: "Recovers", role: "attribute", type: "string" },
        { name: "Basis", role: "attribute", type: "string" },
        { name: "Volume", role: "fact", type: "integer", unit: "by basis" },
      ],
      rows,
    };
  },
};
