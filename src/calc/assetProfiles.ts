/**
 * Asset charge profiles (spec CALC-AST-009 to 012). How an asset's cost is
 * recovered over its remaining life, chosen per version with parameters:
 *
 *   Straight  straight-line depreciation (the default)
 *   Tilted    depreciation grows by g a year: dep = V x t / S, S = ((1+g)^m - 1) / g
 *   Level     level annuity: the capital charge is the same every year
 *   Indexed   indexed annuity: the charge grows by g, or by CPI year by year
 *
 * For the annuities, with V the value to recover, m the remaining life, r the WACC,
 * the remaining life split into periods of p_k years (this year's p_0, then whole
 * years, then any part year) with mid-points T_k years from now and growth G_k:
 *
 *   F       = sum p_k G_k (1+r)^-T_k          (PV at r of 1 a year, mid-period)
 *   C       = V / F                           (charge a year, this year's prices)
 *   closing = V (1+r)^p_0 - C p_0 (1+r)^(p_0/2)
 *
 * and depreciation is opening + additions + revaluation - closing.
 * All arithmetic is Decimal; exponents are multiples of 0.25 years.
 */
import { Decimal } from "./decimal.js";
import type { Parameters } from "./parameters.js";

export const PROFILES = ["Straight", "Tilted", "Level", "Indexed"] as const;
export type Profile = (typeof PROFILES)[number];

export interface ProfileOptions {
  profile: Profile;
  /** Tilted: growth of depreciation. Indexed (fixed): growth of the charge. */
  growth: Decimal;
  /** Indexed only: grow the charge by each year's CPI instead of `growth`. */
  indexCpi: boolean;
  /** Apply to existing assets too, over their remaining life (otherwise new capex only). */
  existing: boolean;
  /** Annuities: work the charge out again every year from the value left (true), or fix it in its first year. */
  recut: boolean;
  /** First financial year the profile applies; straight line before it. Null = from the first model year. */
  from: number | null;
}

const ZERO = new Decimal(0);
const ONE = new Decimal(1);

/** The profile options of a version, from its undated parameters (CALC-AST-009). */
export function profileOptions(params: Parameters, version: string, allYears: string): ProfileOptions {
  const get = (name: string) => params.get(version, allYears, name);
  const flag = (name: string, dflt: boolean) => {
    const v = get(name);
    if (v === undefined) return dflt;
    if (v.equals(1)) return true;
    if (v.isZero()) return false;
    throw new Error(`parameters: ${name} for ${version} must be 1 or 0, got ${v.toString()}`);
  };
  const chosen = PROFILES.filter((p) => flag(`Asset profile: ${p}`, false));
  if (chosen.length > 1) throw new Error(`parameters: ${version} chooses more than one asset profile (${chosen.join(", ")}); set all but one to 0`);
  if (get("Asset profile index: CPI x units") !== undefined) {
    throw new Error(`parameters: ${version} asks for Asset profile index: CPI x units, which is not built yet`);
  }
  const from = get("Asset profile from");
  if (from !== undefined && !from.isInteger()) throw new Error(`parameters: Asset profile from for ${version} must be a financial year such as 2029, got ${from.toString()}`);
  return {
    profile: chosen[0] ?? "Straight",
    growth: get("Asset profile growth") ?? ZERO,
    indexCpi: flag("Asset profile index: CPI", false),
    existing: flag("Asset profile existing assets", false),
    recut: flag("Asset profile recut", true),
    from: from === undefined ? null : from.toNumber(),
  };
}

/** x^e for e a multiple of 0.25 (whole part by multiplication, the rest by square roots). */
export function powQuarter(x: Decimal, e: Decimal): Decimal {
  if (e.isNeg()) return ONE.dividedBy(powQuarter(x, e.negated()));
  const whole = e.floor();
  const rest = e.minus(whole);
  let out = x.pow(whole);
  if (rest.isZero()) return out;
  const half = x.sqrt();
  const quarter = half.sqrt();
  if (rest.equals("0.5")) out = out.times(half);
  else if (rest.equals("0.25")) out = out.times(quarter);
  else if (rest.equals("0.75")) out = out.times(half).times(quarter);
  else throw new Error(`asset profile: exponent ${e.toString()} is not a multiple of a quarter year`);
  return out;
}

/** Straight-line depreciation of `value` for `years` of a `remaining` life (the last year takes the rest). */
export function straightLine(value: Decimal, years: Decimal, remaining: Decimal): Decimal {
  if (!remaining.gt(ZERO)) return ZERO;
  if (years.gte(remaining)) return value;
  return years.equals(ONE) ? value.dividedBy(remaining) : value.times(years).dividedBy(remaining);
}

/** Tilted depreciation: value x years / S(m), S = ((1+g)^m - 1) / g; straight line when g = 0. */
export function tilted(value: Decimal, years: Decimal, remaining: Decimal, g: Decimal): Decimal {
  if (g.isZero() || !remaining.gt(ZERO) || years.gte(remaining)) return straightLine(value, years, remaining);
  const s = powQuarter(ONE.plus(g), remaining).minus(ONE).dividedBy(g);
  return value.times(years).dividedBy(s);
}

/**
 * The annuity factor F: the present value at r of 1 a year over the remaining life, paid mid-period,
 * growing by growthAfter(k) from period k-1 to period k (k = 1, 2, ...).
 */
export function annuityFactor(remaining: Decimal, firstYears: Decimal, r: Decimal, growthAfter: (k: number) => Decimal): Decimal {
  const onePlusR = ONE.plus(r);
  const periods: Decimal[] = [firstYears.lt(remaining) ? firstYears : remaining];
  let left = remaining.minus(periods[0]!);
  while (left.gt(ZERO)) {
    const p = left.gte(ONE) ? ONE : left;
    periods.push(p);
    left = left.minus(p);
  }
  let f = ZERO;
  let start = ZERO;
  let index = ONE;
  for (let k = 0; k < periods.length; k++) {
    if (k > 0) index = index.times(ONE.plus(growthAfter(k)));
    const p = periods[k]!;
    f = f.plus(p.times(index).dividedBy(powQuarter(onePlusR, start.plus(p.dividedBy(2)))));
    start = start.plus(p);
  }
  return f;
}

/** Closing value after a year of `years` that pays `charge` a year at mid-period: V (1+r)^p - C p (1+r)^(p/2). */
export function annuityClosing(value: Decimal, charge: Decimal, years: Decimal, r: Decimal): Decimal {
  const onePlusR = ONE.plus(r);
  return value.times(powQuarter(onePlusR, years)).minus(charge.times(years).times(powQuarter(onePlusR, years.dividedBy(2))));
}
