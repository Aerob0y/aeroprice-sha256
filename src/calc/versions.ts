/**
 * Versions with inheritance. A version may name a parent; it then holds only the
 * rows that differ from its parent. Resolving a version walks the chain from the
 * top ancestor down: within one version, rows with the same key are added up;
 * a child's row replaces its ancestors' row with the same key.
 *
 * The key of a row is its date and dimension columns, except "Version". Attribute
 * columns travel with the row; rows added together must agree on them. So to
 * move capex from one year to another, a child gives the old year a zero row and
 * the new year a new row. An undated row (blank Date) is a different key from a
 * dated one, so a child replaces an undated value with another undated row.
 */
import type { Table } from "../contracts/table.js";
import { Decimal } from "./decimal.js";

export const VERSION_COLUMN = "Version";

/** Chain from the top ancestor to the given version, e.g. ["Actuals", "Base", "Board"]. */
export function versionChain(versions: Table, version: string): string[] {
  const parent = new Map<string, string | null>();
  for (const r of versions.rows) {
    const v = String(r.Version);
    if (parent.has(v)) throw new Error(`Version "${v}" is listed twice`);
    parent.set(v, r.Parent === null || r.Parent === undefined ? null : String(r.Parent));
  }
  const chain: string[] = [];
  let at: string | null = version;
  while (at !== null) {
    if (!parent.has(at)) {
      throw new Error(chain.length ? `Version "${chain[0]}" has unknown parent "${at}"` : `Unknown version "${at}"`);
    }
    if (chain.includes(at)) throw new Error(`Version parents form a loop: ${[...chain].reverse().join(" > ")} > ${at}`);
    chain.unshift(at);
    at = parent.get(at)!;
  }
  return chain;
}

/** Rows of one version, with inheritance applied. The Version column is dropped. */
export function resolveVersion(table: Table, versions: Table, version: string): Table {
  const chain = versionChain(versions, version);
  const facts = table.columns.filter((c) => c.role === "fact");
  const keyCols = table.columns.filter((c) => (c.role === "dimension" || c.role === "date") && c.name !== VERSION_COLUMN).map((c) => c.name);
  const attrCols = table.columns.filter((c) => c.role === "attribute").map((c) => c.name);
  const known = new Set(versions.rows.map((r) => String(r.Version)));
  for (const r of table.rows) {
    if (!known.has(String(r.Version))) throw new Error(`${table.name}: version "${String(r.Version)}" is not in the versions list`);
  }
  const resolved = new Map<string, Table["rows"][number]>();
  for (const v of chain) {
    const own = new Map<string, Table["rows"][number]>();
    for (const r of table.rows) {
      if (r.Version !== v) continue;
      const key = JSON.stringify(keyCols.map((k) => r[k]));
      const prev = own.get(key);
      if (!prev) {
        own.set(key, Object.fromEntries([...keyCols, ...attrCols, ...facts.map((f) => f.name)].map((k) => [k, r[k]!] as const)));
      } else {
        for (const a of attrCols) {
          if (prev[a] !== r[a]) {
            throw new Error(`${table.name}: rows for the same item in version "${v}" disagree on ${a} ("${String(prev[a])}" and "${String(r[a])}")`);
          }
        }
        for (const f of facts) prev[f.name] = addCells(prev[f.name]!, r[f.name]!, f.type, table.name, f.name);
      }
    }
    for (const [k, row] of own) resolved.set(k, row);
  }
  const rows = [...resolved.keys()].sort().map((k) => resolved.get(k)!);
  return {
    name: table.name,
    columns: table.columns.filter((c) => c.name !== VERSION_COLUMN),
    rows,
    ...(table.hierarchies ? { hierarchies: table.hierarchies } : {}),
  };
}

/**
 * Add up rows that share a key. Attributes must agree between rows added together.
 * Rows come out sorted by key.
 */
export function sumByKey(rows: Table["rows"], columns: Table["columns"], keyCols: readonly string[], tableName: string): Table["rows"] {
  const facts = columns.filter((c) => c.role === "fact");
  const attrCols = columns.filter((c) => c.role === "attribute").map((c) => c.name);
  const out = new Map<string, Table["rows"][number]>();
  for (const r of rows) {
    const key = JSON.stringify(keyCols.map((k) => r[k] ?? null));
    const prev = out.get(key);
    if (!prev) {
      out.set(key, Object.fromEntries(columns.map((c) => [c.name, r[c.name] ?? null])));
      continue;
    }
    for (const a of attrCols) {
      if (prev[a] !== r[a]) throw new Error(`${tableName}: rows for the same item disagree on ${a} ("${String(prev[a])}" and "${String(r[a])}")`);
    }
    for (const f of facts) prev[f.name] = addCells(prev[f.name]!, r[f.name] ?? null, f.type, tableName, f.name);
  }
  return [...out.keys()].sort().map((k) => out.get(k)!);
}

function addCells(a: Table["rows"][number][string], b: Table["rows"][number][string], type: string, table: string, col: string) {
  if (a === null) return b;
  if (b === null) return a;
  if (type === "integer") return (a as number) + (b as number);
  if (type === "decimal") return new Decimal(a as string).plus(b as string).toString();
  throw new Error(`${table}: cannot add two "${col}" values of type ${type}`);
}
