/**
 * Price path with a carried balance (spec CALC-PATH). Node "price_path": for
 * every priced version and charge, the agreed price or revenue path charged
 * instead of the model price, and the balance the difference leaves, carried
 * at the WACC until the path has recovered it.
 *
 * Target, per version (dataset `price_paths`: Version, Target, Growth, Start, End):
 *   model            path price = model price (no balance)
 *   price_nominal    a level price
 *   price_real       a price rising by CPI (index 1 in the first path year)
 *   revenue_nominal  a level revenue; price = revenue / volume
 *   revenue_real     a revenue rising by CPI
 *   custom           a price rising by Growth a year
 *   agreed           prices typed per charge and year (dataset `agreed_prices`);
 *                    untyped years use the model price
 *
 * The start level is solved per charge so that PV(path revenue) = PV(model
 * revenue) over the horizon (Start..End, blank = first and last priced year in the global pricing periods),
 * discounting mid-year at each year's WACC:
 *   DFm_t           = 1 / (prod over earlier horizon years of (1 + r) x (1 + r_t)^0.5)
 *   Difference_t    = model revenue_t - path revenue_t                    ($000)
 *   Closing_t       = opening_t x (1 + r_t) + Difference_t x (1 + r_t)^0.5
 * so the balance closes at zero at the end of the horizon. Positive = owed to
 * the airport. The balance is before tax, beside the asset base; for
 * disclosure the carry-forward adjustment is -closing x (1 - tax rate).
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { ALL_YEARS, inputNodeId } from "./inputs.js";
import { PERIODS } from "./periods.js";
import { PRICES } from "./prices.js";

export const PRICE_PATH = "price_path";
/** Optional dataset: the path target of each version. */
export const PRICE_PATHS = "price_paths";
/** Optional dataset: prices typed per version, year and charge, for target "agreed". */
export const AGREED_PRICES = "agreed_prices";
export const PATH_TARGETS = ["model", "price_nominal", "price_real", "revenue_nominal", "revenue_real", "custom", "agreed"] as const;
export type PathTarget = (typeof PATH_TARGETS)[number];

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HALF = new Decimal("0.5");
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : new Decimal(String(v)));

interface Path {
  target: PathTarget;
  growth: Decimal;
  start: string | null;
  end: string | null;
}

/** "FY2030", "2030" or blank: a financial-year label or null. */
function fyOf(v: unknown, version: string, col: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  const m = /^(?:FY)?(\d{4})$/.exec(String(v).trim());
  if (!m) throw new Error(`price_paths: ${col} "${String(v)}" for ${version} should look like FY2030`);
  return `FY${m[1]}`;
}

/** The path of each version from `input:price_paths`. */
export function pathTargets(table: Table | undefined): Map<string, Path> {
  const out = new Map<string, Path>();
  for (const r of table?.rows ?? []) {
    const version = String(r.Version);
    const raw = r.Target === null || r.Target === undefined ? "" : String(r.Target).trim().toLowerCase();
    if (raw === "") continue;
    if (!(PATH_TARGETS as readonly string[]).includes(raw)) throw new Error(`price_paths: target "${String(r.Target)}" for ${version} is not one of ${PATH_TARGETS.join(", ")}`);
    if (r.FY !== undefined && r.FY !== ALL_YEARS) throw new Error(`price_paths: the row for ${version} is dated; a path is set once per version`);
    out.set(version, { target: raw as PathTarget, growth: num(r.Growth) ?? ZERO, start: fyOf(r.Start, version, "Start"), end: fyOf(r.End, version, "End") });
  }
  return out;
}

/** The price path node; it reads `input:price_paths` and `input:agreed_prices` only when those datasets are loaded. */
export function makePricePathNode(opts: { paths: boolean; agreed: boolean }): CalcNode {
  return {
    id: PRICE_PATH,
    version: 3,
    reads: {
      datasets: [],
      settings: [],
      nodes: [PRICES, PERIODS, inputNodeId("parameters"), ...(opts.paths ? [inputNodeId(PRICE_PATHS)] : []), ...(opts.agreed ? [inputNodeId(AGREED_PRICES)] : [])],
    },
    run({ nodes }) {
      const params = parameterLookup(nodes[inputNodeId("parameters")]!);
      const paths = pathTargets(nodes[inputNodeId(PRICE_PATHS)]);
      const years = nodes[PERIODS]!.rows.map((r) => String(r.FY)); // every model year, in order
      const globalYears = new Set(nodes[PERIODS]!.rows.filter((r) => r.Period !== null && r.Period !== undefined).map((r) => String(r.FY)));
      const priced = new Map<string, Table["rows"][number]>();
      const charges = new Map<string, unknown>(); // charge -> end point it recovers
      const basisOf = new Map<string, string | null>();
      const pricedYears = new Map<string, Set<string>>();
      for (const r of nodes[PRICES]!.rows) {
        priced.set(JSON.stringify([r.Version, r.FY, r.Charge]), r);
        charges.set(String(r.Charge), r.Recovers ?? null);
        basisOf.set(String(r.Charge), r.Basis === null || r.Basis === undefined ? null : String(r.Basis));
        pricedYears.set(String(r.Version), (pricedYears.get(String(r.Version)) ?? new Set()).add(String(r.FY)));
      }
      const agreed = new Map<string, Decimal>();
      const typed = new Set<string>();
      for (const r of nodes[inputNodeId(AGREED_PRICES)]?.rows ?? []) {
        const price = num(r.Price);
        if (price === null) continue;
        const charge = String(r.Charge ?? "");
        if (!charges.has(charge)) throw new Error(`agreed_prices: "${charge}" (${String(r.Version)}) is not a priced charge`);
        if (r.FY === null || r.FY === undefined || r.FY === ALL_YEARS) throw new Error(`agreed_prices: the row for "${charge}" (${String(r.Version)}) has no date`);
        agreed.set(JSON.stringify([String(r.Version), String(r.FY), charge]), price);
        typed.add(String(r.Version));
      }

      const rows: Table["rows"] = [];
      for (const version of params.versions) {
        const inPrices = years.filter((y) => pricedYears.get(version)?.has(y));
        if (!inPrices.length) continue;
        // The default horizon is the priced years in the global pricing periods: a charge's own longer periods
        // (a levy from an earlier year, CALC-PRC-008) do not stretch every other charge's path.
        const inGlobal = inPrices.filter((y) => globalYears.has(y));
        const span = inGlobal.length ? inGlobal : inPrices;
        const path = paths.get(version) ?? { target: typed.has(version) ? "agreed" : "model", growth: ZERO, start: null, end: null };
        const start = path.start ?? span[0]!;
        const end = path.end ?? span[span.length - 1]!;
        const from = years.indexOf(start);
        const to = years.indexOf(end);
        if (from < 0 || to < 0) throw new Error(`price_paths: the horizon ${start}-${end} for ${version} is outside the model years`);
        if (to < from) throw new Error(`price_paths: the horizon for ${version} ends (${end}) before it starts (${start})`);
        const horizon = years.slice(from, to + 1);

        // Discounting and the path index, shared by every charge of the version.
        let acc = ONE;
        let index = ONE;
        const timing = horizon.map((fy, i) => {
          const growth = ONE.plus(params.need(version, fy, "WACC"));
          const half = growth.pow(HALF);
          const dfm = ONE.dividedBy(acc.times(half));
          acc = acc.times(growth);
          if (i > 0) {
            if (path.target === "price_real" || path.target === "revenue_real") index = index.times(ONE.plus(params.need(version, fy, "CPI")));
            if (path.target === "custom") index = index.times(ONE.plus(path.growth));
          }
          return { fy, growth, half, dfm, index, tax: params.need(version, fy, "Tax rate") };
        });

        for (const [charge, end] of [...charges].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
          const lines = timing.map((t) => {
            const p = priced.get(JSON.stringify([version, t.fy, charge]));
            return { ...t, price: num(p?.Price) ?? ZERO, vol: num(p?.Volume) ?? ZERO, revenue: num(p?.Revenue) ?? ZERO };
          });
          const pvModel = lines.reduce((s, l) => s.plus(l.revenue.times(l.dfm)), ZERO);
          const solve = (denominator: Decimal) => {
            if (denominator.isZero() && !pvModel.isZero()) throw new Error(`price_path: "${charge}" (${version}) has model revenue to match but no volume on its ${path.target} path`);
            return denominator.isZero() ? ZERO : pvModel.dividedBy(denominator);
          };
          let pathOf: (l: (typeof lines)[number]) => { price: Decimal; revenue: Decimal };
          if (path.target === "price_nominal" || path.target === "price_real" || path.target === "custom") {
            const level = solve(lines.reduce((s, l) => s.plus(l.index.times(l.vol).times(l.dfm)), ZERO).dividedBy(1000));
            pathOf = (l) => ({ price: level.times(l.index), revenue: level.times(l.index).times(l.vol).dividedBy(1000) });
          } else if (path.target === "revenue_nominal" || path.target === "revenue_real") {
            // A year with no volume earns no path revenue (as in CALC-PRC-004).
            const level = solve(lines.reduce((s, l) => (l.vol.isZero() ? s : s.plus(l.index.times(l.dfm))), ZERO));
            pathOf = (l) => (l.vol.isZero() ? { price: ZERO, revenue: ZERO } : { price: level.times(l.index).times(1000).dividedBy(l.vol), revenue: level.times(l.index) });
          } else if (path.target === "agreed") {
            pathOf = (l) => {
              const set = agreed.get(JSON.stringify([version, l.fy, charge]));
              return set === undefined ? { price: l.price, revenue: l.revenue } : { price: set, revenue: set.times(l.vol).dividedBy(1000) };
            };
          } else {
            pathOf = (l) => ({ price: l.price, revenue: l.revenue });
          }
          let opening = ZERO;
          for (const l of lines) {
            const p = pathOf(l);
            const difference = l.revenue.minus(p.revenue);
            const closing = opening.times(l.growth).plus(difference.times(l.half));
            rows.push({
              Version: version,
              FY: l.fy,
              Charge: charge,
              "End point": end === null || end === undefined ? null : String(end),
              Basis: basisOf.get(charge) ?? null,
              Target: path.target,
              "Closing balance": closing.toString(),
              "Opening balance": opening.toString(),
              Difference: difference.toString(),
              "Model price": l.price.toString(),
              "Path price": p.price.toString(),
              Volume: l.vol.toString(),
              "Model revenue": l.revenue.toString(),
              "Path revenue": p.revenue.toString(),
              "Carry-forward adjustment": closing.negated().times(ONE.minus(l.tax)).toString(),
              "Path index": l.index.toString(),
              "Discount factor": l.dfm.toString(),
            });
            opening = closing;
          }
        }
      }
      const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
      const price = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$ per unit of basis" });
      return {
        name: PRICE_PATH,
        columns: [
          { name: "Version", role: "dimension", type: "string" },
          { name: "FY", role: "dimension", type: "string" },
          { name: "Charge", role: "dimension", type: "string" },
          { name: "End point", role: "attribute", type: "string" },
          { name: "Basis", role: "attribute", type: "string" },
          { name: "Target", role: "attribute", type: "string" },
          money("Closing balance"),
          money("Opening balance"),
          money("Difference"),
          price("Model price"),
          price("Path price"),
          { name: "Volume", role: "fact", type: "decimal", unit: "by basis" },
          money("Model revenue"),
          money("Path revenue"),
          money("Carry-forward adjustment"),
          { name: "Path index", role: "fact", type: "decimal", unit: "index" },
          { name: "Discount factor", role: "fact", type: "decimal", unit: "factor" },
        ],
        rows,
      };
    },
  };
}
