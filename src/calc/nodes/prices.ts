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
 * over each period, for each charge. The requirement is already net of other
 * revenue (building blocks); "Other revenue" shows the charge's share of it, so
 * Revenue + Other revenue is the till's total regulated revenue.
 *
 * With cashFlowTiming "days" the requirement is valued in cash-flow form on the
 * template's dates instead (spec CALC-PRC-007), so that an XIRR over the priced
 * flows equals the WACC:
 *   PV(requirement) = share x [ opening value on the period's first day
 *                     + each later year's (opening - last year's closing) on its first day
 *                     + (additions + opex + tax) of each year on its expenditure date
 *                     - closing value of the last year on the period's last day ]
 *   additions       = closing - opening - revaluation + depreciation (net of disposals)
 * and revenue (price x volume) is discounted from its revenue date.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup, type Parameters } from "../parameters.js";
import { intSetting, stringSetting } from "../settings.js";
import { fyLabel } from "../time.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { CHARGE_VOLUMES } from "./chargeVolumes.js";
import { inputNodeId } from "./inputs.js";
import { parsePeriods, periodClock, PERIODS, TIMING_SETTINGS, type PricingPeriod, type YearTimes } from "./periods.js";

export const PRICES = "prices";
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

/** How a charge is priced: its periods, first charge year and price profile (CALC-PRC-008, CALC-PRC-009). */
export interface ChargeTerms {
  charge: string;
  end: string;
  basis: string | null;
  /** Each pricing period with its years and their timing, in year order. */
  periods: [string, { fy: string; discountYears: Decimal; expenditureYears: Decimal; openingYears: Decimal; closingYears: Decimal }[]][];
  firstCharge: number | null;
  profile: "Fare index" | "Asset growth";
  holdOnZero: boolean;
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Read a charge's own Periods, First charge year, Profile and Hold on zero; blank means the global periods, no start year, the fare index. */
export function chargeTerms(
  c: Table["rows"][number],
  firstFY: number,
  lastFY: number,
  clock: (p: PricingPeriod, fy: number) => YearTimes,
  globalPeriods: ReadonlyMap<string, ChargeTerms["periods"][number][1]>,
): ChargeTerms {
  const charge = String(c.Charge);
  const own = text(c.Periods);
  const periods: ChargeTerms["periods"] = own === ""
    ? [...globalPeriods]
    : parsePeriods(own, firstFY, lastFY, `charges: "${charge}" Periods`).sort((a, b) => a.first - b.first).map((p) => {
        const ys = [];
        for (let fy = p.first; fy <= p.last; fy++) {
          const t = clock(p, fy);
          ys.push({ fy: fyLabel(fy), discountYears: t.rev, expenditureYears: t.exp, openingYears: t.open, closingYears: t.close });
        }
        return [p.name, ys];
      });
  const start = text(c["First charge year"]);
  const m = /^(?:FY)?(\d{4})$/.exec(start);
  if (start !== "" && !m) throw new Error(`charges: "${charge}" First charge year "${start}" should look like FY2029`);
  const profile = text(c.Profile) || "Fare index";
  if (profile !== "Fare index" && profile !== "Asset growth") throw new Error(`charges: "${charge}" Profile must be "Fare index" or "Asset growth", got "${profile}"`);
  const hold = text(c["Hold on zero"]).toUpperCase();
  if (hold !== "" && hold !== "Y" && hold !== "N") throw new Error(`charges: "${charge}" Hold on zero must be Y or N, got "${hold}"`);
  return { charge, end: String(c.Recovers ?? ""), basis: c.Basis === null || c.Basis === undefined ? null : String(c.Basis), periods, firstCharge: m ? Number(m[1]) : null, profile, holdOnZero: hold === "Y" };
}

/**
 * The price index of every year of a charge's periods. Before the first charge year it is 0 and in it 1.
 * Fare index: 1 in each period's first year, then x (1 + CPI) x (1 + tilt). Asset growth: from the
 * first charge year (or the first year of the first period), x (opening gross asset value / last year's)
 * x (1 + CPI) x (1 + tilt) every year, never reset at a new period; a zero last-year value holds the
 * ratio at 1 with Hold on zero, and is an error otherwise.
 */
export function priceIndex(
  c: ChargeTerms,
  block: (fy: number, col: string) => Decimal,
  cpi: (fy: number) => Decimal,
  tilt: (fy: number) => Decimal,
): Map<string, Decimal> {
  const out = new Map<string, Decimal>();
  const fyNum = (fy: string) => Number(fy.slice(2));
  const all = c.periods.flatMap(([, ys]) => ys.map((y) => fyNum(y.fy)));
  if (all.length === 0) return out;
  const periodStart = new Set(c.periods.map(([, ys]) => fyNum(ys[0]!.fy)));
  const from = c.firstCharge ?? all[0]!;
  let index = ZERO;
  for (let fy = Math.min(all[0]!, from); fy <= all.at(-1)!; fy++) {
    if (fy < from) index = ZERO;
    else if (fy === from) index = ONE;
    else if (c.profile === "Fare index" && periodStart.has(fy)) index = ONE;
    else {
      let ratio = ONE;
      if (c.profile === "Asset growth") {
        const before = block(fy - 1, "Opening gross asset value");
        const now = block(fy, "Opening gross asset value");
        if (!before.isZero()) ratio = now.dividedBy(before);
        else if (!c.holdOnZero) throw new Error(`prices: "${c.charge}" follows its gross asset value, which is zero in FY${fy - 1}; set Hold on zero to Y to hold the price`);
      }
      index = index.times(ratio).times(ONE.plus(cpi(fy))).times(ONE.plus(tilt(fy)));
    }
    out.set(fyLabel(fy), index);
  }
  return out;
}

export const pricesNode: CalcNode = {
  id: PRICES,
  version: 5,
  reads: {
    datasets: ["charges"],
    settings: ["priceEscalation", "firstFY", "lastFY", ...TIMING_SETTINGS],
    nodes: [BUILDING_BLOCKS, CHARGE_VOLUMES, PERIODS, inputNodeId("parameters")],
  },
  run({ datasets, settings, nodes }) {
    const escalation = stringSetting(settings, "priceEscalation");
    if (escalation !== "CPI" && escalation !== "Flat") throw new Error(`priceEscalation must be "CPI" or "Flat", got "${escalation}"`);
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
    const shares = chargeShares(datasets.charges!);
    const cashFlowForm = stringSetting(settings, "cashFlowTiming") === "days";
    const requirement = new Map<string, Decimal>();
    const blocks = new Map<string, Table["rows"][number]>();
    for (const r of nodes[BUILDING_BLOCKS]!.rows) {
      const key = JSON.stringify([r.Version, r.FY, r["End point"]]);
      requirement.set(key, new Decimal(String(r["Revenue requirement"])));
      blocks.set(key, r);
    }
    const block = (version: string, fy: string, end: string, col: string) => {
      const v = blocks.get(JSON.stringify([version, fy, end]))?.[col];
      return v === null || v === undefined ? ZERO : new Decimal(String(v));
    };
    const volume = new Map<string, Decimal>();
    for (const r of nodes[CHARGE_VOLUMES]!.rows) volume.set(JSON.stringify([r.Version, r.FY, r.Charge]), new Decimal(String(r.Volume)));
    const years = (v: unknown) => (v === null || v === undefined ? ZERO : new Decimal(String(v)));
    type Year = { fy: string; discountYears: Decimal; expenditureYears: Decimal; openingYears: Decimal; closingYears: Decimal };
    const globalPeriods = new Map<string, Year[]>();
    for (const p of nodes[PERIODS]!.rows) {
      if (p.Period === null || p.Period === undefined) continue;
      const name = String(p.Period);
      globalPeriods.set(name, [...(globalPeriods.get(name) ?? []), {
        fy: String(p.FY),
        discountYears: years(p["Discount years"]),
        expenditureYears: years(p["Expenditure years"]),
        openingYears: years(p["Opening years"]),
        closingYears: years(p["Closing years"]),
      }]);
    }
    const firstFY = intSetting(settings, "firstFY");
    const lastFY = intSetting(settings, "lastFY");
    const clock = periodClock(settings);
    const charges = [...datasets.charges!.rows].sort((a, b) => (String(a.Charge) < String(b.Charge) ? -1 : 1)).map((c) => chargeTerms(c, firstFY, lastFY, clock, globalPeriods));

    const rows: Table["rows"] = [];
    for (const version of params.versions) {
      for (const c of charges) {
        const { charge, end } = c;
        const share = shares.get(charge)!;
        const index = priceIndex(c, (fy, col) => block(version, fyLabel(fy), end, col), (fy) => (escalation === "CPI" ? params.need(version, fyLabel(fy), "CPI") : ZERO), (fy) => chargeTilt(params, version, fyLabel(fy), charge));
        for (const [period, yrs] of c.periods) {
          const wacc = params.need(version, yrs[0]!.fy, "WACC");
          const df = (t: Decimal) => ONE.dividedBy(ONE.plus(wacc).pow(t));
          const lines = yrs.map((y) => ({
            ...y,
            discount: df(y.discountYears),
            index: index.get(y.fy)!,
            tilt: chargeTilt(params, version, y.fy, charge),
            req: (requirement.get(JSON.stringify([version, y.fy, end])) ?? ZERO).times(share),
            vol: volume.get(JSON.stringify([version, y.fy, charge])) ?? ZERO,
            other: block(version, y.fy, end, "Other revenue").negated().times(share),
          }));
          /** Present value of the end point's requirement in cash-flow form (cashFlowTiming "days"). */
          const cashFlowPV = () => {
            let pv = ZERO;
            yrs.forEach((t, i) => {
              const b = (col: string) => block(version, t.fy, end, col);
              const opening = b("Opening asset value");
              const closing = b("Closing asset value");
              // Building blocks show revaluation negated (as a deduction).
              const additions = closing.minus(opening).plus(b("Revaluation")).plus(b("Depreciation"));
              const openingFlow = i === 0 ? opening : opening.minus(block(version, yrs[i - 1]!.fy, end, "Closing asset value"));
              pv = pv.plus(openingFlow.times(df(t.openingYears)));
              pv = pv.plus(additions.plus(b("Opex")).plus(b("Tax")).times(df(t.expenditureYears)));
              // Other revenue (shown negated) arrives with revenue and is netted off.
              pv = pv.plus(b("Other revenue").times(df(t.discountYears)));
              if (i === yrs.length - 1) pv = pv.minus(closing.times(df(t.closingYears)));
            });
            return pv.times(share);
          };
          const pvReq = cashFlowForm ? cashFlowPV() : lines.reduce((s, l) => s.plus(l.req.times(l.discount)), ZERO);
          const pvUnits = lines.reduce((s, l) => s.plus(l.vol.times(l.index).times(l.discount)), ZERO);
          if (pvUnits.isZero() && !pvReq.isZero()) throw new Error(`prices: "${charge}" has costs to recover in ${period} (${version}) but no volume`);
          const first = pvUnits.isZero() ? ZERO : pvReq.times(1000).dividedBy(pvUnits);
          for (const l of lines) {
            const price = first.times(l.index);
            rows.push({
              Version: version,
              Period: period,
              FY: l.fy,
              Charge: charge,
              Recovers: end,
              Basis: c.basis,
              Price: price.toString(),
              Revenue: price.times(l.vol).dividedBy(1000).toString(),
              "Revenue requirement": l.req.toString(),
              "Other revenue": l.other.toString(),
              Volume: l.vol.toString(),
              "Price index": l.index.toString(),
              Tilt: l.tilt.toString(),
              "Discount factor": l.discount.toString(),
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
        { name: "Other revenue", role: "fact", type: "decimal", unit: "$000" },
        { name: "Volume", role: "fact", type: "decimal", unit: "by basis" },
        { name: "Price index", role: "fact", type: "decimal", unit: "index" },
        { name: "Tilt", role: "fact", type: "decimal", unit: "rate" },
        { name: "Discount factor", role: "fact", type: "decimal", unit: "factor" },
      ],
      rows,
    };
  },
};
