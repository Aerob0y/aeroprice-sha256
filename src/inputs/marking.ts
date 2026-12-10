/**
 * Apply a column marking to raw rows of text: check the header, convert each
 * cell to its declared type, and produce a Table plus a list of problems.
 * Errors stop the dataset being used; warnings do not.
 */
import type { DatasetMarking } from "../contracts/marking.js";
import { parseTable, type Cell, type Column, type Table } from "../contracts/table.js";
import { checkHierarchy } from "./hierarchy.js";

export interface Issue {
  level: "error" | "warning";
  /** 1-based row number in the file, header = 1; 0 when not about one row. */
  row: number;
  column?: string;
  message: string;
}

export interface MarkingResult {
  table: Table | null;
  issues: Issue[];
}

const DECIMAL = /^-?\d+(\.\d+)?$/;
const INTEGER = /^-?\d+$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function validDate(text: string): boolean {
  const m = ISO_DATE.exec(text);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= days[mo - 1]!;
}

/** Remove thousands separators and normalise a decimal to plain text such as "-1200.5". */
function normaliseDecimal(text: string): string | null {
  const t = text.replace(/,/g, "").trim();
  if (!DECIMAL.test(t)) return null;
  const [whole, frac] = t.split(".") as [string, string | undefined];
  const neg = whole.startsWith("-");
  const digits = (neg ? whole.slice(1) : whole).replace(/^0+(?=\d)/, "");
  const f = frac?.replace(/0+$/, "");
  const out = f ? `${digits}.${f}` : digits;
  return neg && out !== "0" ? `-${out}` : out;
}

export function applyMarking(raw: readonly (readonly string[])[], marking: DatasetMarking): MarkingResult {
  const issues: Issue[] = [];
  const header = (raw[0] ?? []).map((h) => h.trim());
  const used = marking.columns.filter((c) => c.role !== "ignore");
  const index = new Map<string, number>();
  for (const c of marking.columns) {
    const at = header.indexOf(c.name);
    if (at < 0) issues.push({ level: "error", row: 1, column: c.name, message: `Column "${c.name}" is not in the file` });
    else index.set(c.name, at);
  }
  for (const h of header) {
    if (!marking.columns.some((c) => c.name === h)) {
      issues.push({ level: "warning", row: 1, column: h, message: `Column "${h}" is not marked and will be ignored` });
    }
  }
  const dates = used.filter((c) => c.role === "date");
  if (dates.length > 1) issues.push({ level: "error", row: 0, message: "Mark at most one date column" });
  if (issues.some((i) => i.level === "error")) return { table: null, issues };

  const rows: Record<string, Cell>[] = [];
  raw.slice(1).forEach((cells, r) => {
    const fileRow = r + 2;
    if (cells.every((c) => c.trim() === "")) return;
    if (cells.length !== header.length) {
      issues.push({ level: "error", row: fileRow, message: `Row has ${cells.length} cells; the header has ${header.length}` });
      return;
    }
    const out: Record<string, Cell> = {};
    for (const c of used) {
      const text = (cells[index.get(c.name)!] ?? "").trim();
      if (text === "") {
        out[c.name] = null;
        continue;
      }
      if (c.type === "string") out[c.name] = text;
      else if (c.type === "date") {
        if (!validDate(text)) issues.push({ level: "error", row: fileRow, column: c.name, message: `"${text}" is not a date (use YYYY-MM-DD)` });
        out[c.name] = text;
      } else if (c.type === "integer") {
        const t = text.replace(/,/g, "");
        if (!INTEGER.test(t) || !Number.isSafeInteger(Number(t))) {
          issues.push({ level: "error", row: fileRow, column: c.name, message: `"${text}" is not a whole number` });
          out[c.name] = null;
        } else out[c.name] = Number(t);
      } else {
        const d = normaliseDecimal(text);
        if (d === null) issues.push({ level: "error", row: fileRow, column: c.name, message: `"${text}" is not a number` });
        out[c.name] = d;
      }
    }
    rows.push(out);
  });

  const columns: Column[] = used.map((c) => ({
    name: c.name,
    role: c.role as Column["role"],
    type: c.type,
    ...(c.unit ? { unit: c.unit } : {}),
  }));
  for (const h of marking.hierarchies) {
    for (const level of h.levels) {
      const col = used.find((c) => c.name === level);
      if (!col || col.role !== "dimension") {
        issues.push({ level: "error", row: 0, column: level, message: `Hierarchy "${h.name}": "${level}" is not a dimension column` });
      }
    }
  }
  if (issues.some((i) => i.level === "error")) return { table: null, issues };
  const table = parseTable({
    name: marking.dataset,
    columns,
    rows,
    ...(marking.hierarchies.length ? { hierarchies: marking.hierarchies } : {}),
  });
  for (const h of marking.hierarchies) issues.push(...checkHierarchy(table, h));
  return { table: issues.some((i) => i.level === "error") ? null : table, issues };
}
