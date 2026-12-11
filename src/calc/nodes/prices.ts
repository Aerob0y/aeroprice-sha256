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
 * Charges with a Weight recovering one end point are priced as one group (spec CALC-PRC-010): volume
 * becomes weighted units (sum of volume x weight), the first price is per weighted unit, and each
 * member's price is that x its weight, so prices keep the ratio of their weights exactly.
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
 *
 * Locked years (CALC-PRC-012..014): when a `past_prices` dataset is loaded, a
 * year with a row for the charge keeps its set price and earns its known
 * revenue (the Revenue given, else set price x volume). It carries no weight in
 * the solve; its known revenue is netted off the requirement:
 *   First price  = 1000 x (PV(requirement) - PV(known revenue)) / PV(unlocked volume x index)
 * so the remaining years recover whatever makes the whole period's PV zero:
 * an implicit wash-up of past over- or under-recovery. In a weighted group a
 * locked member drops out of that year's weighted units.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup, type Parameters } from "../parameters.js";
import { intSetting, stringSetting } from "../settings.js";
import { fyLabel } from "../time.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { CHARGE_VOLUMES } from "./chargeVolumes.js";
import { ALL_YEARS, inputNodeId } from "./inputs.js";
import { parsePeriods, periodClock, PERIODS, TIMING_SETTINGS, type PricingPeriod, type YearTimes } from "./periods.js";

export const PRICES = "prices";
/** The optional dataset of locked years: set price and/or known revenue by version, year and charge. */
export const PAST_PRICES = "past_prices";
const ZERO = new Decimal(0);
const ONE = new Decimal(1);

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

/**
 * A pricing group: the charges priced together on one solved price. An unweighted charge is a group of
 * its own; all charges with a Weight that recover the same end point form one group (CALC-PRC-010).
 */
export interface PricingGroup {
  end: string;
  /** The group's share of its end point's requirement: the sum of its members' shares, or 1 when blank. */
  share: Decimal;
  /** Members in charge order, each with its weight (null: unweighted, a group of one). */
  members: { charge: string; weight: Decimal | null }[];
}

/**
 * Group charges and check their shares of each end point (CALC-PRC-001, CALC-PRC-010). A blank share means 1
 * and is allowed only when one charge, or one weighted group with every share blank, recovers that end point;
 * shares for one end point SHALL add to exactly 1.
 */
export function pricingGroups(charges: Table): PricingGroup[] {
  const byEnd = new Map<string, Table["rows"]>();
  for (const c of [...charges.rows].sort((a, b) => (String(a.Charge) < String(b.Charge) ? -1 : 1))) {
    const end = String(c.Recovers ?? "");
    if (end === "") throw new Error(`charges: "${String(c.Charge)}" does not say which end point it recovers`);
    byEnd.set(end, [...(byEnd.get(end) ?? []), c]);
  }
  const out: PricingGroup[] = [];
  for (const [end, list] of [...byEnd].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const weighted = list.filter((c) => !blank(c.Weight));
    const units: Table["rows"][] = [...list.filter((c) => blank(c.Weight)).map((c) => [c]), ...(weighted.length ? [weighted] : [])];
    const blanks = list.filter((c) => blank(c.Share));
    if (blanks.length && units.length > 1) throw new Error(`charges: ${end} is recovered by ${list.length} charges, so each needs a Share`);
    if (blanks.length && blanks.length !== list.length) throw new Error(`charges: the weighted charges recovering ${end} need a Share on every one or on none`);
    let total = ZERO;
    for (const unit of units) {
      let share = ZERO;
      const members = unit.map((c) => {
        const charge = String(c.Charge);
        const s = blanks.length ? ONE : new Decimal(String(c.Share));
        if (s.isNegative()) throw new Error(`charges: "${charge}" has a negative share`);
        share = share.plus(s);
        let weight: Decimal | null = null;
        if (!blank(c.Weight)) {
          const w = String(c.Weight).trim();
          if (!/^\d+(\.\d+)?$/.test(w) || new Decimal(w).isZero()) throw new Error(`charges: "${charge}" Weight must be a number above 0, got "${w}"`);
          weight = new Decimal(w);
        }
        return { charge, weight };
      });
      if (blanks.length) share = ONE;
      total = total.plus(share);
      out.push({ end, share, members });
    }
    if (!total.equals(1)) throw new Error(`charges: shares of the charges recovering ${end} add to ${total.toString()}, not 1`);
  }
  return out;
}

/** Each charge's share of its end point's requirement; a weighted charge has its group's share. */
export function chargeShares(charges: Table): Map<string, Decimal> {
  const out = new Map<string, Decimal>();
  for (const g of pricingGroups(charges)) for (const m of g.members) out.set(m.charge, g.share);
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
  version: 8,
  reads: {
    datasets: ["charges"],
    settings: ["priceEscalation", "firstFY", "lastFY", ...TIMING_SETTINGS],
    nodes: [BUILDING_BLOCKS, CHARGE_VOLUMES, PERIODS, inputNodeId("parameters"), ...(pastPrices ? [inputNodeId(PAST_PRICES)] : [])],
  },
  run({ datasets, settings, nodes }) {
    const escalation = stringSetting(settings, "priceEscalation");
    if (escalation !== "CPI" && escalation !== "Flat") throw new Error(`priceEscalation must be "CPI" or "Flat", got "${escalation}"`);
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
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
    const rows: Table["rows"] = [];
    const terms = new Map(datasets.charges!.rows.map((c) => [String(c.Charge), chargeTerms(c, firstFY, lastFY, clock, globalPeriods)]));
    const groups = pricingGroups(datasets.charges!);
    const locked = lockedYears(nodes[inputNodeId(PAST_PRICES)], new Set(terms.keys()));
    for (const g of groups) {
      const [head, ...rest] = g.members.map((m) => terms.get(m.charge)!);
      const same = (t: ChargeTerms) => t.basis === head!.basis && t.firstCharge === head!.firstCharge && t.profile === head!.profile && t.holdOnZero === head!.holdOnZero && JSON.stringify(t.periods) === JSON.stringify(head!.periods);
      for (const t of rest) if (!same(t)) throw new Error(`charges: the weighted charges recovering ${g.end} ("${head!.charge}", "${t.charge}") need the same Basis, Periods, First charge year, Profile and Hold on zero`);
    }

    /** Rows per charge, emitted in charge order. */
    const byCharge = new Map<string, Table["rows"]>();
    for (const version of params.versions) {
      for (const g of groups) {
        const { end, share } = g;
        const c = terms.get(g.members[0]!.charge)!;
        const indexOf = (charge: string) => priceIndex(c, (fy, col) => block(version, fyLabel(fy), end, col), (fy) => (escalation === "CPI" ? params.need(version, fyLabel(fy), "CPI") : ZERO), (fy) => chargeTilt(params, version, fyLabel(fy), charge));
        const index = indexOf(g.members[0]!.charge);
        for (const m of g.members.slice(1)) {
          const own = indexOf(m.charge);
          for (const [fy, v] of index) if (!own.get(fy)!.equals(v)) throw new Error(`prices: the weighted charges recovering ${end} need the same tilt, but "${g.members[0]!.charge}" and "${m.charge}" differ in ${fy} (${version})`);
        }
        const groupName = g.members.length === 1 ? `"${g.members[0]!.charge}"` : `the weighted charges recovering ${end}`;
        for (const [period, yrs] of c.periods) {
          const wacc = params.need(version, yrs[0]!.fy, "WACC");
          const df = (t: Decimal) => ONE.dividedBy(ONE.plus(wacc).pow(t));
          const lines = yrs.map((y) => {
            const vols = g.members.map((m) => volume.get(JSON.stringify([version, y.fy, m.charge])) ?? ZERO);
            // Weighted units: each member's volume times its weight (an unweighted charge counts its volume as is).
            const units = g.members.map((m, i) => (m.weight ? vols[i]!.times(m.weight) : vols[i]!));
            // Locked members (CALC-PRC-012): known revenue, and a set price (else the price that revenue implies).
            const locks = g.members.map((m, i) => {
              const lock = locked.get(JSON.stringify([version, y.fy, m.charge]));
              if (!lock) return null;
              const known = lock.revenue ?? lock.price!.times(vols[i]!).dividedBy(1000);
              return { known, price: lock.price ?? (vols[i]!.isZero() ? ZERO : known.times(1000).dividedBy(vols[i]!)) };
            });
            return {
              locks,
              known: locks.reduce((s, l) => (l ? s.plus(l.known) : s), ZERO),
              openUnits: units.reduce((s, u, i) => (locks[i] ? s : s.plus(u)), ZERO),
              ...y,
              discount: df(y.discountYears),
              index: index.get(y.fy)!,
              req: (requirement.get(JSON.stringify([version, y.fy, end])) ?? ZERO).times(share),
              vols,
              units,
              unitTotal: units.reduce((s, u) => s.plus(u), ZERO),
              other: block(version, y.fy, end, "Other revenue").negated().times(share),
            };
          });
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
          // Known revenue of locked years is netted off (on the revenue dates); locked units carry no weight (CALC-PRC-013).
          const pvKnown = lines.reduce((s, l) => s.plus(l.known.times(l.discount)), ZERO);
          const toSolve = pvReq.minus(pvKnown);
          const pvUnits = lines.reduce((s, l) => s.plus(l.openUnits.times(l.index).times(l.discount)), ZERO);
          const open = lines.some((l) => l.locks.some((x) => !x));
          if (open && pvUnits.isZero() && !toSolve.isZero()) throw new Error(`prices: ${groupName} has costs to recover in ${period} (${version}) but no volume`);
          // The price of one (weighted) unit; a member's price is that times its weight.
          const first = pvUnits.isZero() ? ZERO : toSolve.times(1000).dividedBy(pvUnits);
          g.members.forEach((m, i) => {
            const out = byCharge.get(m.charge) ?? [];
            for (const l of lines) {
              const unitPrice = first.times(l.index);
              const lock = l.locks[i];
              const price = lock ? lock.price : m.weight ? unitPrice.times(m.weight) : unitPrice;
              // A weighted member is shown with its part of the group's requirement: its share of the year's weighted units.
              const part = (v: Decimal) => (g.members.length === 1 ? v : l.unitTotal.isZero() ? v.dividedBy(g.members.length) : v.times(l.units[i]!).dividedBy(l.unitTotal));
              out.push({
                Version: version,
                Period: period,
                FY: l.fy,
                Charge: m.charge,
                Recovers: end,
                Basis: c.basis,
                Price: price.toString(),
                Revenue: (lock ? lock.known : price.times(l.vols[i]!).dividedBy(1000)).toString(),
                "Revenue requirement": part(l.req).toString(),
                "Other revenue": part(l.other).toString(),
                Volume: l.vols[i]!.toString(),
                "Price index": l.index.toString(),
                Tilt: chargeTilt(params, version, l.fy, m.charge).toString(),
                "Discount factor": l.discount.toString(),
                Locked: lock ? "Yes" : "No",
              });
            }
            byCharge.set(m.charge, out);
          });
        }
      }
      for (const charge of [...byCharge.keys()].sort()) rows.push(...byCharge.get(charge)!);
      byCharge.clear();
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
        { name: "Locked", role: "attribute", type: "string" },
      ],
      rows,
    };
  },
  };
}

/** The prices node without locked years (no `past_prices` dataset loaded). */
export const pricesNode: CalcNode = makePricesNode(false);
