/** Financial year helpers. A financial year is named by the calendar year it ends in. */

/** "2027-07-01" with year-end month 6 -> 2028. Dates are ISO strings; no Date objects or time zones. */
export function financialYearOf(isoDate: string, yearEndMonth: number): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`Not an ISO date (YYYY-MM-DD): ${isoDate}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  return month > yearEndMonth ? year + 1 : year;
}

export const fyLabel = (fy: number): string => `FY${fy}`;

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export function lastDayOfMonth(year: number, month: number): string {
  const leap = month === 2 && ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0);
  const day = DAYS[month - 1]! + (leap ? 1 : 0);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Days from 1970-01-01 to an ISO date, by whole-number arithmetic on the calendar
 * (no Date objects), so date differences count leap days exactly.
 */
export function dayNumber(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`Not an ISO date (YYYY-MM-DD): ${isoDate}`);
  let y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo <= 2) y -= 1;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
