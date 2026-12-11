/**
 * Pricing periods and cash-flow timing (spec CALC-PER). Node "periods": one row
 * per financial year of the time grid, naming the pricing period it falls in
 * (if any), its year within that period, and how far into the period its cash
 * flows are taken to arrive, for discounting.
 *
 * Settings:
 *   pricingPeriods  "PSE4: FY2028-FY2032; PSE5: FY2033-FY2037" (one or more, ";" between)
 *   cashFlowTiming  "mid-year" (cash flows half way through each year), "end-year", or
 *                   "days": the Commerce Commission pricing template timing, where revenue
 *                   arrives revenueDaysBeforeYearEnd days (default 148) and expenditure
 *                   expenditureDaysBeforeYearEnd days (default 182) before each year end,
 *                   the opening value on the period's first day and the closing value on
 *                   its last day, with time = days elapsed / 365 as Excel XIRR counts it.
 *
 * Times, in years from the period's first day:
 *   Discount years     when the year's revenue arrives
 *   Expenditure years  when the year's opex, capex and tax are paid
 *   Opening years      the first day of the year (0 for the period's first year)
 *   Closing years      the last day of the year
 * Mid-year and end-year: revenue and expenditure at year in period - 0.5 (or - 0), opening at
 * year in period - 1 and closing at year in period.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { intSetting, stringSetting } from "../settings.js";
import { dayNumber, fyLabel, lastDayOfMonth } from "../time.js";

export const PERIODS = "periods";

export interface PricingPeriod {
  name: string;
  first: number;
  /** The last year priced: the period's own last year, or lastFY when the period runs past the model end. */
  last: number;
  /** The last year as written; later than `last` when the period is truncated (spec CALC-PER-004). */
  declaredLast: number;
}

/** Parse the pricingPeriods setting. */
export function parsePeriods(text: string, firstFY: number, lastFY: number, what = "pricingPeriods"): PricingPeriod[] {
  const out: PricingPeriod[] = [];
  for (const part of text.split(";").map((p) => p.trim()).filter((p) => p !== "")) {
    const m = /^(.+?):\s*FY(\d{4})\s*-\s*FY(\d{4})$/.exec(part);
    if (!m) throw new Error(`${what}: "${part}" should look like "PSE4: FY2028-FY2032"`);
    const declaredLast = Number(m[3]);
    const p = { name: m[1]!.trim(), first: Number(m[2]), last: Math.min(declaredLast, lastFY), declaredLast };
    if (declaredLast < p.first) throw new Error(`${what}: ${p.name} ends before it starts`);
    // A period that starts inside the model but runs past its end is truncated at lastFY (a warning, CALC-PER-004).
    if (p.first < firstFY || p.first > lastFY) throw new Error(`${what}: ${p.name} runs outside the model years FY${firstFY}-FY${lastFY}`);
    const clash = out.find((q) => p.first <= q.last && q.first <= p.last);
    if (clash) throw new Error(`${what}: ${p.name} overlaps ${clash.name}`);
    if (out.some((q) => q.name === p.name)) throw new Error(`${what}: ${p.name} is named twice`);
    out.push(p);
  }
  return out;
}

export const TIMINGS = ["mid-year", "end-year", "days"] as const;

export function timingOffset(timing: string): Decimal {
  if (timing === "mid-year") return new Decimal("0.5");
  if (timing === "end-year") return new Decimal(1);
  throw new Error(`cashFlowTiming must be "mid-year", "end-year" or "days", got "${timing}"`);
}

/** A whole number of days before year end, from 0 to 364. */
function daysSetting(settings: Parameters<typeof intSetting>[0], key: string): number {
  const v = intSetting(settings, key);
  if (v < 0 || v > 364) throw new Error(`${key} must be from 0 to 364 days, got ${v}`);
  return v;
}

const YEAR_DAYS = new Decimal(365);
const years = (days: number) => new Decimal(days).dividedBy(YEAR_DAYS);

export interface YearTimes {
  /** Revenue, expenditure, the year's opening and its closing, in years from the period's first day. */
  rev: Decimal;
  exp: Decimal;
  open: Decimal;
  close: Decimal;
}

/** The settings that time cash flows (also read by `prices` for charges with their own periods). */
export const TIMING_SETTINGS = ["yearEndMonth", "cashFlowTiming", "revenueDaysBeforeYearEnd", "expenditureDaysBeforeYearEnd"] as const;

/** A function timing year `fy` of period `p` under the timing settings (CALC-PER-001, CALC-PER-003). */
export function periodClock(settings: Parameters<typeof intSetting>[0]): (p: PricingPeriod, fy: number) => YearTimes {
  const timing = stringSetting(settings, "cashFlowTiming");
  if (timing !== "days") {
    const offset = timingOffset(timing);
    return (p, fy) => {
      const i = fy - p.first;
      return { rev: offset.plus(i), exp: offset.plus(i), open: new Decimal(i), close: new Decimal(i + 1) };
    };
  }
  const yem = intSetting(settings, "yearEndMonth");
  const revDays = daysSetting(settings, "revenueDaysBeforeYearEnd");
  const expDays = daysSetting(settings, "expenditureDaysBeforeYearEnd");
  const yearEnd = (fy: number) => dayNumber(lastDayOfMonth(fy, yem));
  return (p, fy) => {
    const start = yearEnd(p.first - 1) + 1;
    const end = yearEnd(fy);
    return { rev: years(end - revDays - start), exp: years(end - expDays - start), open: years(yearEnd(fy - 1) + 1 - start), close: years(end - start) };
  };
}

export const periodsNode: CalcNode = {
  id: PERIODS,
  version: 3,
  reads: {
    datasets: [],
    settings: ["firstFY", "lastFY", "pricingPeriods", ...TIMING_SETTINGS],
    nodes: [],
  },
  run({ settings }) {
    const first = intSetting(settings, "firstFY");
    const last = intSetting(settings, "lastFY");
    const periods = parsePeriods(stringSetting(settings, "pricingPeriods"), first, last);
    const clock = periodClock(settings);
    const rows: Table["rows"] = [];
    for (let fy = first; fy <= last; fy++) {
      const p = periods.find((q) => fy >= q.first && fy <= q.last);
      const t = p ? clock(p, fy) : null;
      rows.push({
        FY: fyLabel(fy),
        Period: p ? p.name : null,
        "Year in period": p ? fy - p.first + 1 : null,
        "Discount years": t ? t.rev.toString() : null,
        "Expenditure years": t ? t.exp.toString() : null,
        "Opening years": t ? t.open.toString() : null,
        "Closing years": t ? t.close.toString() : null,
      });
    }
    const time = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "years" });
    return {
      name: PERIODS,
      columns: [
        { name: "FY", role: "dimension", type: "string" },
        { name: "Period", role: "attribute", type: "string" },
        { name: "Year in period", role: "fact", type: "integer" },
        time("Discount years"),
        time("Expenditure years"),
        time("Opening years"),
        time("Closing years"),
      ],
      rows,
    };
  },
};
