/**
 * Pricing periods and cash-flow timing (spec CALC-PER). Node "periods": one row
 * per financial year of the time grid, naming the pricing period it falls in
 * (if any), its year within that period, and how far into the period its cash
 * flows are taken to arrive, for discounting.
 *
 * Settings:
 *   pricingPeriods  "PSE4: FY2028-FY2032; PSE5: FY2033-FY2037" (one or more, ";" between)
 *   cashFlowTiming  "mid-year" (cash flows half way through each year) or "end-year"
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { intSetting, stringSetting } from "../settings.js";
import { fyLabel } from "../time.js";

export const PERIODS = "periods";

export interface PricingPeriod {
  name: string;
  first: number;
  last: number;
}

/** Parse the pricingPeriods setting. */
export function parsePeriods(text: string, firstFY: number, lastFY: number): PricingPeriod[] {
  const out: PricingPeriod[] = [];
  for (const part of text.split(";").map((p) => p.trim()).filter((p) => p !== "")) {
    const m = /^(.+?):\s*FY(\d{4})\s*-\s*FY(\d{4})$/.exec(part);
    if (!m) throw new Error(`pricingPeriods: "${part}" should look like "PSE4: FY2028-FY2032"`);
    const p = { name: m[1]!.trim(), first: Number(m[2]), last: Number(m[3]) };
    if (p.last < p.first) throw new Error(`pricingPeriods: ${p.name} ends before it starts`);
    if (p.first < firstFY || p.last > lastFY) throw new Error(`pricingPeriods: ${p.name} runs outside the model years FY${firstFY}-FY${lastFY}`);
    const clash = out.find((q) => p.first <= q.last && q.first <= p.last);
    if (clash) throw new Error(`pricingPeriods: ${p.name} overlaps ${clash.name}`);
    if (out.some((q) => q.name === p.name)) throw new Error(`pricingPeriods: ${p.name} is named twice`);
    out.push(p);
  }
  return out;
}

export function timingOffset(timing: string): Decimal {
  if (timing === "mid-year") return new Decimal("0.5");
  if (timing === "end-year") return new Decimal(1);
  throw new Error(`cashFlowTiming must be "mid-year" or "end-year", got "${timing}"`);
}

export const periodsNode: CalcNode = {
  id: PERIODS,
  version: 1,
  reads: { datasets: [], settings: ["firstFY", "lastFY", "pricingPeriods", "cashFlowTiming"], nodes: [] },
  run({ settings }) {
    const first = intSetting(settings, "firstFY");
    const last = intSetting(settings, "lastFY");
    const periods = parsePeriods(stringSetting(settings, "pricingPeriods"), first, last);
    const offset = timingOffset(stringSetting(settings, "cashFlowTiming"));
    const rows: Table["rows"] = [];
    for (let fy = first; fy <= last; fy++) {
      const p = periods.find((q) => fy >= q.first && fy <= q.last);
      rows.push({
        FY: fyLabel(fy),
        Period: p ? p.name : null,
        "Year in period": p ? fy - p.first + 1 : null,
        "Discount years": p ? offset.plus(fy - p.first).toString() : null,
      });
    }
    return {
      name: PERIODS,
      columns: [
        { name: "FY", role: "dimension", type: "string" },
        { name: "Period", role: "attribute", type: "string" },
        { name: "Year in period", role: "fact", type: "integer" },
        { name: "Discount years", role: "fact", type: "decimal", unit: "years" },
      ],
      rows,
    };
  },
};
