/**
 * Average price per passenger (spec CALC-AVG). Node "average_price": for every
 * priced version and financial year, what a passenger pays on average across the
 * passenger charges, each weighted by its own passengers:
 *
 *   Average price = 1000 x sum(Revenue) / sum(Volume)   over prices rows with Basis "Passengers"
 *
 * Revenue is in $000 and volume in passengers, so the result is in dollars per
 * passenger. A year with no passenger volume has no average (blank, not zero).
 *
 * A levy on top of the passenger charges (a charge with its own Periods or a First charge year, CALC-PRC-008) is
 * paid by the same passengers: its revenue counts, its passengers do not, so they are not counted twice.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { PRICES } from "./prices.js";

export const AVERAGE_PRICE = "average_price";
const PASSENGERS = "Passengers";

export const averagePriceNode: CalcNode = {
  id: AVERAGE_PRICE,
  version: 2,
  reads: { datasets: ["charges"], settings: [], nodes: [PRICES] },
  run({ datasets, nodes }) {
    const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
    const levies = new Set((datasets.charges?.rows ?? []).filter((c) => filled(c.Periods) || filled(c["First charge year"])).map((c) => String(c.Charge)));
    const sums = new Map<string, { period: string | null; revenue: Decimal; volume: Decimal; charged: boolean }>();
    for (const r of nodes[PRICES]!.rows) {
      if (r.Basis !== PASSENGERS) continue;
      const key = JSON.stringify([String(r.Version), String(r.FY)]);
      const levy = levies.has(String(r.Charge));
      const s = sums.get(key) ?? { period: null, revenue: new Decimal(0), volume: new Decimal(0), charged: false };
      s.revenue = s.revenue.plus(String(r.Revenue ?? "0"));
      if (!levy) {
        s.volume = s.volume.plus(String(r.Volume ?? "0"));
        s.charged = true;
        if (s.period === null && r.Period !== null && r.Period !== undefined) s.period = String(r.Period);
      }
      sums.set(key, s);
    }
    // Years with only a levy priced (before the passenger charges' periods) have no average of their own.
    const rows: Table["rows"] = [...sums.keys()].filter((key) => sums.get(key)!.charged).sort().map((key) => {
      const [version, fy] = JSON.parse(key) as [string, string];
      const s = sums.get(key)!;
      return {
        Version: version,
        FY: fy,
        Period: s.period,
        "Average price": s.volume.isZero() ? null : s.revenue.times(1000).dividedBy(s.volume).toString(),
        Revenue: s.revenue.toString(),
        Passengers: s.volume.toString(),
      };
    });
    return {
      name: AVERAGE_PRICE,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Period", role: "attribute", type: "string" },
        { name: "Average price", role: "fact", type: "decimal", unit: "$ per passenger" },
        { name: "Revenue", role: "fact", type: "decimal", unit: "$000" },
        { name: "Passengers", role: "fact", type: "decimal", unit: "passengers" },
      ],
      rows,
    };
  },
};
