/**
 * Prices and revenue (spec CALC-PRC). Node "prices": for every priced version,
 * pricing period and charge, one row per year of the period with the price,
 * the revenue it earns, and the revenue requirement it recovers.
 *
 *   Requirement  = building-block revenue requirement of the charge's end point
 *                  (Recovers) x the charge's Share ($000)
 *   Price index  = 1 in the first year; then x (1 + CPI) x (1 + tilt) each year
 *                  ("CPI"), or x (1 + tilt) each year ("Flat") (setting priceEscalation)
 *   Tilt         = parameter "Tilt: <charge>", else "Tilt", else 0, for the
 *                  version and year (so a child version can change only the tilt)
 *   Discount     = 1 / (1 + WACC)^(discount years), WACC of the period's first year
 *   First price  = 1000 x PV(requirement) / PV(volume x index)   ($ per unit of basis)
 *   Price        = first price x index;  Revenue = price x volume / 1000 ($000)
 * so the present value of revenue equals the present value of the requirement
 * over each period, for each charge.
 *
 * Locked years (CALC-PRC-007..009): when a `past_prices` dataset is loaded, a
 * year with a row for the charge keeps its set price and earns its known
 * revenue (the Revenue given, else set price x volume). It carries no weight in
 * the solve; its known revenue is netted off the requirement:
 *   First price  = 1000 x (PV(requirement) - PV(known revenue)) / PV(unlocked volume x index)
 * so the remaining years recover whatever makes the whole period's PV zero:
 * an implicit wash-up of past over- or under-recovery.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup, type Parameters } from "../parameters.js";
import { stringSetting } from "../settings.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { CHARGE_VOLUMES } from "./chargeVolumes.js";
import { ALL_YEARS, inputNodeId } from "./inputs.js";
import { PERIODS } from "./periods.js";

export const PRICES = "prices";
/** The optional dataset of locked years: set price and/or known revenue by version, year and charge. */
export const PAST_PRICES = "past_prices";
const ZERO = new Decimal(0);
const ONE = new Decimal(1);

/** Each charge's share of its end point's requirement. Blank means 1 and is allowed only for a sole charge. */
export function chargeShares(charges: Table): Map<string, Decimal> {
  const byEnd = new Map<string, Table["rows"]>();
  for (const c of charges.rows) {
    const end = String(c.Recovers ?? "");
    if (end === "") throw new Error(`charges: "${String(c.Charge)}" does not say which end point it recovers`);
    byEnd.set(end, [...(byEnd.get(end) ?? []), c]);
  }
  const out = new Map<string, Decimal>();
  for (const [end, list] of byEnd) {
    const blank = list.filter((c) => c.Share === null || c.Share === undefined || c.Share === "");
    if (blank.length && list.length > 1) throw new Error(`charges: ${end} is recovered by ${list.length} charges, so each needs a Share`);
    let total = ZERO;
    for (const c of list) {
      const share = blank.length ? ONE : new Decimal(String(c.Share));
      if (share.isNegative()) throw new Error(`charges: "${String(c.Charge)}" has a negative share`);
      out.set(String(c.Charge), share);
      total = total.plus(share);
    }
    if (!total.equals(1)) throw new Error(`charges: shares of the charges recovering ${end} add to ${total.toString()}, not 1`);
  }
  return out;
}

/** The tilt of a charge's price path in a version and year: "Tilt: <charge>", else "Tilt", else 0. */
export function chargeTilt(params: Parameters, version: string, fy: string, charge: string): Decimal {
  return params.get(version, fy, `Tilt: ${charge}`) ?? params.get(version, fy, "Tilt") ?? ZERO;
}

interface Locked {
  price: Decimal | null;
  revenue: Decimal | null;
}

/** Locked years from `input:past_prices`, by version, year and charge. A row with neither price nor revenue locks nothing; undated rows and unknown charges are errors. */
export function lockedYears(table: Table | undefined, charges: ReadonlySet<string>): Map<string, Locked> {
  const out = new Map<string, Locked>();
  if (!table) return out;
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : new Decimal(String(v)));
  for (const r of table.rows) {
    const charge = String(r.Charge ?? "");
    const price = num(r.Price);
    const revenue = num(r.Revenue);
    if (price === null && revenue === null) continue; // nothing to lock: a child version can blank a parent's row to unlock the year
    if (!charges.has(charge)) throw new Error(`past_prices: "${charge}" (${String(r.Version)}) is not a charge in charges`);
    if (r.FY === null || r.FY === undefined || r.FY === ALL_YEARS) throw new Error(`past_prices: the row for "${charge}" (${String(r.Version)}) has no date; a locked year needs one`);
    out.set(JSON.stringify([String(r.Version), String(r.FY), charge]), { price, revenue });
  }
  return out;
}

/** The prices node; with `pastPrices` it also reads `input:past_prices` and holds its years locked. */
export function makePricesNode(pastPrices: boolean): CalcNode {
  return {
    id: PRICES,
    version: 3,
    reads: {
      datasets: ["charges"],
      settings: ["priceEscalation"],
      nodes: [BUILDING_BLOCKS, CHARGE_VOLUMES, PERIODS, inputNodeId("parameters"), ...(pastPrices ? [inputNodeId(PAST_PRICES)] : [])],
    },
    run({ datasets, settings, nodes }) {
      const escalation = stringSetting(settings, "priceEscalation");
      if (escalation !== "CPI" && escalation !== "Flat") throw new Error(`priceEscalation must be "CPI" or "Flat", got "${escalation}"`);
      const params = parameterLookup(nodes[inputNodeId("parameters")]!);
      const shares = chargeShares(datasets.charges!);
      const requirement = new Map<string, Decimal>();
      for (const r of nodes[BUILDING_BLOCKS]!.rows) requirement.set(JSON.stringify([r.Version, r.FY, r["End point"]]), new Decimal(String(r["Revenue requirement"])));
      const volume = new Map<string, Decimal>();
      for (const r of nodes[CHARGE_VOLUMES]!.rows) volume.set(JSON.stringify([r.Version, r.FY, r.Charge]), new Decimal(String(r.Volume)));
      const periods = new Map<string, { fy: string; discountYears: Decimal }[]>();
      for (const p of nodes[PERIODS]!.rows) {
        if (p.Period === null || p.Period === undefined) continue;
        const name = String(p.Period);
        periods.set(name, [...(periods.get(name) ?? []), { fy: String(p.FY), discountYears: new Decimal(String(p["Discount years"])) }]);
      }
      const charges = [...datasets.charges!.rows].sort((a, b) => (String(a.Charge) < String(b.Charge) ? -1 : 1));
      const locked = lockedYears(nodes[inputNodeId(PAST_PRICES)], new Set(charges.map((c) => String(c.Charge))));

      const rows: Table["rows"] = [];
      for (const version of params.versions) {
        for (const [period, years] of periods) {
          const wacc = params.need(version, years[0]!.fy, "WACC");
          const timing = years.map((y, i) => ({
            ...y,
            cpi: i > 0 && escalation === "CPI" ? params.need(version, y.fy, "CPI") : ZERO,
            discount: ONE.dividedBy(ONE.plus(wacc).pow(y.discountYears)),
          }));
          for (const c of charges) {
            const charge = String(c.Charge);
            const share = shares.get(charge)!;
            let index = ONE;
            const lines = timing.map((t, i) => {
              const tilt = chargeTilt(params, version, t.fy, charge);
              if (i > 0) index = index.times(ONE.plus(t.cpi)).times(ONE.plus(tilt));
              return { ...t, index, tilt };
            }).map((t) => {
              const vol = volume.get(JSON.stringify([version, t.fy, charge])) ?? ZERO;
              const lock = locked.get(JSON.stringify([version, t.fy, charge]));
              const known = lock ? (lock.revenue ?? lock.price!.times(vol).dividedBy(1000)) : null;
              return {
                ...t,
                req: (requirement.get(JSON.stringify([version, t.fy, String(c.Recovers)])) ?? ZERO).times(share),
                vol,
                known,
                // A locked year shows its set price, else the price its known revenue implies (0 with no volume).
                setPrice: lock ? (lock.price ?? (vol.isZero() ? ZERO : known!.times(1000).dividedBy(vol))) : null,
              };
            });
            const pvReq = lines.reduce((s, l) => s.plus(l.req.times(l.discount)), ZERO);
            const pvKnown = lines.reduce((s, l) => (l.known ? s.plus(l.known.times(l.discount)) : s), ZERO);
            const pvUnits = lines.reduce((s, l) => (l.known ? s : s.plus(l.vol.times(l.index).times(l.discount))), ZERO);
            const toSolve = pvReq.minus(pvKnown);
            const open = lines.some((l) => !l.known);
            if (open && pvUnits.isZero() && !toSolve.isZero()) throw new Error(`prices: "${charge}" has costs to recover in ${period} (${version}) but no volume`);
            const first = pvUnits.isZero() ? ZERO : toSolve.times(1000).dividedBy(pvUnits);
            for (const l of lines) {
              const price = l.setPrice ?? first.times(l.index);
              rows.push({
                Version: version,
                Period: period,
                FY: l.fy,
                Charge: charge,
                Recovers: c.Recovers ?? null,
                Basis: c.Basis ?? null,
                Price: price.toString(),
                Revenue: (l.known ?? price.times(l.vol).dividedBy(1000)).toString(),
                "Revenue requirement": l.req.toString(),
                Volume: l.vol.toString(),
                "Price index": l.index.toString(),
                Tilt: l.tilt.toString(),
                "Discount factor": l.discount.toString(),
                Locked: l.known ? "Yes" : "No",
              });
            }
          }
        }
      }
      return {
        name: PRICES,
        columns: [
          { name: "Version", role: "dimension", type: "string" },
          { name: "Period", role: "attribute", type: "string" },
          { name: "FY", role: "dimension", type: "string" },
          { name: "Charge", role: "dimension", type: "string" },
          { name: "Recovers", role: "attribute", type: "string" },
          { name: "Basis", role: "attribute", type: "string" },
          { name: "Price", role: "fact", type: "decimal", unit: "$ per unit of basis" },
          { name: "Revenue", role: "fact", type: "decimal", unit: "$000" },
          { name: "Revenue requirement", role: "fact", type: "decimal", unit: "$000" },
          { name: "Volume", role: "fact", type: "decimal", unit: "by basis" },
          { name: "Price index", role: "fact", type: "decimal", unit: "index" },
          { name: "Tilt", role: "fact", type: "decimal", unit: "rate" },
          { name: "Discount factor", role: "fact", type: "decimal", unit: "factor" },
          { name: "Locked", role: "attribute", type: "string" },
        ],
        rows,
      };
    },
  };
}

/** The prices node without locked years (no `past_prices` dataset loaded). */
export const pricesNode: CalcNode = makePricesNode(false);
