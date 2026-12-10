/**
 * The one Decimal configuration for all calculation. Precision and rounding
 * are fixed here so every machine and browser gives the same digits.
 * Decimals cross module boundaries as strings, never as JavaScript numbers.
 */
import DecimalBase from "decimal.js";

export const Decimal = DecimalBase.clone({
  precision: 34,
  rounding: DecimalBase.ROUND_HALF_EVEN,
  toExpNeg: -40,
  toExpPos: 40,
});
export type Decimal = InstanceType<typeof Decimal>;

/** Fixed-point text with the given decimal places, e.g. toFixedString(d, 2) -> "12.50". */
export const toFixedString = (d: Decimal, places: number): string => d.toFixed(places);
