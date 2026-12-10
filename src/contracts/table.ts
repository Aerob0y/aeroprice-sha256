/**
 * Contract: Table.
 * Every dataset and every calculation result is a Table: a named, long-format
 * set of rows with declared columns. Modules exchange Tables and nothing else.
 */
import { z } from "zod";

/**
 * date: when the row applies. dimension: part of what identifies the row.
 * fact: a number that is added up. attribute: a descriptive value carried with
 * the row (e.g. a project's asset class or commissioning date) that is not part
 * of the row's identity.
 */
export const ColumnRole = z.enum(["date", "dimension", "attribute", "fact"]);
export type ColumnRole = z.infer<typeof ColumnRole>;

export const ColumnType = z.enum(["string", "integer", "decimal", "date"]);
export type ColumnType = z.infer<typeof ColumnType>;

export const Column = z.object({
  name: z.string().min(1),
  role: ColumnRole,
  type: ColumnType,
  /** Unit of a fact column, e.g. "passengers", "NZD". */
  unit: z.string().optional(),
});
export type Column = z.infer<typeof Column>;

/** A cell holds a string, a number or null. Decimals are held as strings. */
export const Cell = z.union([z.string(), z.number(), z.null()]);
export type Cell = z.infer<typeof Cell>;

export const TableHierarchy = z.object({
  name: z.string().min(1),
  /** Dimension columns, top level first. */
  levels: z.array(z.string().min(1)).min(1),
});

export const Table = z.object({
  name: z.string().min(1),
  columns: z.array(Column).min(1),
  rows: z.array(z.record(z.string(), Cell)),
  hierarchies: z.array(TableHierarchy).optional(),
});
export type Table = z.infer<typeof Table>;

/** Validate a table against the contract and check every row has exactly the declared columns. */
export function parseTable(value: unknown): Table {
  const table = Table.parse(value);
  const names = table.columns.map((c) => c.name);
  if (new Set(names).size !== names.length) {
    throw new Error(`Table ${table.name}: duplicate column names`);
  }
  for (const h of table.hierarchies ?? []) {
    for (const level of h.levels) {
      const col = table.columns.find((c) => c.name === level);
      if (!col || col.role !== "dimension") {
        throw new Error(`Table ${table.name}: hierarchy ${h.name} level ${level} is not a dimension column`);
      }
    }
  }
  table.rows.forEach((row, i) => {
    const keys = Object.keys(row);
    const missing = names.filter((n) => !(n in row));
    const extra = keys.filter((k) => !names.includes(k));
    if (missing.length || extra.length) {
      throw new Error(
        `Table ${table.name} row ${i}: missing [${missing.join(", ")}] extra [${extra.join(", ")}]`,
      );
    }
  });
  return table;
}
