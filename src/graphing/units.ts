/**
 * Units in words, and the scale a chart axis is drawn in. Display only: the numbers themselves never change.
 *
 * A column's unit may point at another column ("by basis", "see Unit", "$ per unit of basis"): each row then takes
 * its unit from that column, and a chart shows the unit of the rows it draws.
 */
import type { Table } from "../contracts/table.js";

/** Charge bases in words: plural for volumes, singular for prices. */
const BASES: Record<string, [string, string]> = {
  passengers: ["passengers", "passenger"],
  movements: ["movements", "movement"],
  mctow: ["MCTOW tonnes", "MCTOW tonne"],
};
const basisWords = (v: string): [string, string] => BASES[v.toLowerCase()] ?? [v, v];

/** The column a unit points at ("by basis", "see Unit", "$ per unit of basis"), if the table has it. */
function pointer(unit: string, table: Table): { column: string; price: boolean } | null {
  const m = /^(?:by|see)\s+(.+)$/i.exec(unit.trim()) ?? /^\$\s*per unit of\s+(.+)$/i.exec(unit.trim());
  if (!m) return null;
  const column = table.columns.find((c) => c.name.toLowerCase() === m[1]!.toLowerCase())?.name;
  return column ? { column, price: unit.trim().startsWith("$") } : null;
}

/**
 * The unit of each row of a measure, in raw form (e.g. "NZD000", "passengers", "$ per passenger", "rate").
 * Units that point at a column are read from that column; a blank row value gives "".
 */
export function rowUnit(table: Table, measure: string): { column: string | null; of: (row: Table["rows"][number]) => string } {
  const unit = table.columns.find((c) => c.name === measure)?.unit ?? "";
  const p = pointer(unit, table);
  if (!p) return { column: null, of: () => unit };
  return {
    column: p.column,
    of: (row) => {
      const v = row[p.column];
      if (v === null || v === undefined) return "";
      const [many, one] = p.column.toLowerCase() === "basis" ? basisWords(String(v)) : [String(v), String(v)];
      return p.price ? `$ per ${one}` : many;
    },
  };
}

type Kind = "thousands" | "money" | "price" | "percent" | "other";

function kindOf(unit: string): { kind: Kind; currency: string; per: string } {
  const u = unit.trim();
  const money = /^(NZD|AUD|USD|\$)\s*(000|k)?$/i.exec(u);
  if (money) return { kind: money[2] ? "thousands" : "money", currency: money[1]!.toUpperCase(), per: "" };
  const price = /^\$\s*per\s+(.+)$/i.exec(u);
  if (price) return { kind: "price", currency: "$", per: price[1]! };
  if (/^(rate|share|%)$/i.test(u)) return { kind: "percent", currency: "", per: "" };
  return { kind: "other", currency: "", per: "" };
}

/** A unit in words for the numbers table and CSV, at the scale the values are stored in: "NZD thousands", "%"... */
export function unitWords(unit: string | null | undefined): string {
  if (!unit) return "";
  const real = /^first-year\s+(.+)$/i.exec(unit.trim());
  if (real) return `first-year ${unitWords(real[1]!)}`;
  const { kind, currency } = kindOf(unit);
  if (kind === "thousands") return `${currency === "$" ? "$" : currency} thousands`;
  if (kind === "percent") return unit.toLowerCase() === "%" ? "%" : `${unit.toLowerCase()} (fraction, 0.05 = 5%)`;
  return unit;
}

/** True for a rate or share (shown as %): values that are never added up. Several units ("rate / share") count too. */
export function isRate(unit: string | null | undefined): boolean {
  if (!unit) return false;
  return unit.split(" / ").every((u) => kindOf(u).kind === "percent");
}

/** True when every row of a measure is a rate or share, including units read per row ("see Unit"). */
export function measureIsRate(table: Table, measure: string): boolean {
  const { of } = rowUnit(table, measure);
  const units = new Set(table.rows.map(of).filter(Boolean));
  return units.size > 0 && [...units].every((u) => isRate(u));
}

/** Display units that are the same thing: "rate" and "share" are both shown as %. */
export function displayKey(unit: string): string {
  const k = kindOf(unit);
  return k.kind === "percent" ? "%" : k.kind === "thousands" ? `${k.currency}000` : unit;
}

/** How a chart axis shows values: multiply by `factor`, show with up to `decimals` decimals, label it `label`. */
export interface AxisScale {
  factor: number;
  decimals: number;
  label: string;
}

/**
 * The scale for one axis, chosen from its largest value: money in $m, falling to $k then $; prices in $ falling to
 * cents; rates in % with enough decimals that no value shows as 0.0%. Other units are shown as they are.
 */
export function axisScale(unit: string | null | undefined, largest: number, smallestNonZero: number): AxisScale {
  if (!unit) return { factor: 1, decimals: 2, label: "" };
  // Real money ("first-year $000", "first-year $ per passenger") scales as the money it is, and says so.
  const real = /^first-year\s+(.+)$/i.exec(unit.trim());
  if (real) {
    const inner = axisScale(real[1]!, largest, smallestNonZero);
    return { ...inner, label: `first-year ${inner.label}`.trim() };
  }
  const { kind, currency, per } = kindOf(unit);
  // New Zealand dollars are the model's own currency, shown as "$"; any other currency keeps its code.
  const sym = currency === "$" || currency === "NZD" ? "$" : `${currency} `;
  if (kind === "thousands" || kind === "money") {
    const dollars = largest * (kind === "thousands" ? 1000 : 1);
    const base = kind === "thousands" ? 1000 : 1;
    if (dollars >= 1e6) return { factor: base / 1e6, decimals: 1, label: `${sym}m` };
    if (dollars >= 1e3) return { factor: base / 1e3, decimals: 1, label: `${sym}k` };
    return { factor: base, decimals: 0, label: sym.trim() };
  }
  if (kind === "price") {
    return largest >= 1 || largest === 0 ? { factor: 1, decimals: 2, label: `$ per ${per}` } : { factor: 100, decimals: 1, label: `cents per ${per}` };
  }
  if (kind === "percent") {
    const factor = unit.trim() === "%" ? 1 : 100;
    let decimals = 1;
    // Enough decimals that the smallest non-zero value does not round to 0.0%.
    while (decimals < 6 && smallestNonZero > 0 && smallestNonZero * factor < 0.5 * 10 ** -decimals) decimals++;
    return { factor, decimals, label: "%" };
  }
  return { factor: 1, decimals: 2, label: unit };
}
