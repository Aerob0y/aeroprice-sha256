/**
 * Suggest a column marking from the file itself, for the user to confirm.
 * Rules, in order, for each column:
 * - "Version" is a dimension.
 * - All filled cells are ISO dates: the first such column is the date, later ones are attributes.
 * - All filled cells are whole numbers: a fact (integer); a column named like "...year(s)" or "...ID" stays as is.
 * - All filled cells are numbers: a fact (decimal).
 * - A column named Description, Notes or Comment: ignored.
 * - Anything else: a dimension.
 */
import type { ColumnMarking, DatasetMarking } from "../contracts/marking.js";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const INT = /^-?[\d,]+$/;
const NUM = /^-?[\d,]*\.?\d+$/;
const IGNORE = /^(description|notes?|comments?)$/i;

export function suggestMarking(raw: readonly (readonly string[])[], dataset: string): DatasetMarking {
  const header = raw[0] ?? [];
  let haveDate = false;
  const columns: ColumnMarking[] = header.map((name, i) => {
    const values = raw.slice(1).map((r) => (r[i] ?? "").trim()).filter((v) => v !== "");
    const all = (re: RegExp) => values.length > 0 && values.every((v) => re.test(v));
    if (name === "Version") return { name, role: "dimension", type: "string" };
    if (IGNORE.test(name)) return { name, role: "ignore", type: "string" };
    if (all(ISO)) {
      const role = haveDate ? "attribute" : "date";
      haveDate = true;
      return { name, role, type: "date" };
    }
    if (all(INT)) return { name, role: "fact", type: "integer" };
    if (all(NUM)) return { name, role: "fact", type: "decimal" };
    return { name, role: "dimension", type: "string" };
  });
  return { dataset, columns, hierarchies: [] };
}

/** A dataset name from a file name: "Opex 2027.csv" -> "opex_2027". */
export function datasetName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").replace(/.*[\\/]/, "");
  return base.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "dataset";
}
