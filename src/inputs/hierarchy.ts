/**
 * Hierarchy checks. A hierarchy is a list of dimension columns, top first.
 * A member is identified by its full path (Terminal > Expansion stage 1 > Fitout),
 * so the same name may appear under different parents.
 * Ragged hierarchies are allowed: lower levels may be blank (Corporate > Insurance),
 * but a blank level may not have a filled level below it.
 */
import type { Hierarchy } from "../contracts/marking.js";
import type { Table } from "../contracts/table.js";
import type { Issue } from "./marking.js";

export function checkHierarchy(table: Table, h: Hierarchy): Issue[] {
  const issues: Issue[] = [];
  table.rows.forEach((row, r) => {
    const values = h.levels.map((l) => row[l]);
    if (values[0] === null || values[0] === undefined) {
      issues.push({ level: "error", row: r + 2, column: h.levels[0]!, message: `Hierarchy "${h.name}": top level is blank` });
      return;
    }
    const firstBlank = values.findIndex((v) => v === null);
    if (firstBlank >= 0 && values.slice(firstBlank).some((v) => v !== null)) {
      issues.push({
        level: "error",
        row: r + 2,
        column: h.levels[firstBlank]!,
        message: `Hierarchy "${h.name}": "${h.levels[firstBlank]}" is blank but a lower level is filled`,
      });
    }
  });
  return issues;
}

/** The path of a row in a hierarchy, ragged levels dropped, e.g. ["Corporate", "Insurance"]. */
export function memberPath(row: Table["rows"][number], h: Hierarchy): string[] {
  const path: string[] = [];
  for (const l of h.levels) {
    const v = row[l];
    if (v === null || v === undefined) break;
    path.push(String(v));
  }
  return path;
}
