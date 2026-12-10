/**
 * Input nodes (spec CALC-IN). One node per uploaded dataset that has facts:
 * every version resolved with inheritance, dates turned into financial years,
 * and rows added up by version, financial year and dimensions. This is what the
 * input tabs and charts show.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Cell, Column, Table } from "../../contracts/table.js";
import { intSetting } from "../settings.js";
import { financialYearOf, fyLabel } from "../time.js";
import { sumByKey, resolveVersion, VERSION_COLUMN } from "../versions.js";

export const ALL_YEARS = "All years";
export const inputNodeId = (dataset: string) => `input:${dataset}`;

/** A versions table listing every version used in a dataset, with no parents. */
function flatVersions(table: Table): Table {
  const names = [...new Set(table.rows.map((r) => String(r[VERSION_COLUMN])))].sort();
  return {
    name: "versions",
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Parent", role: "dimension", type: "string" },
    ],
    rows: names.map((v) => ({ Version: v, Parent: null })),
  };
}

export function inputNode(dataset: string, withVersions: boolean): CalcNode {
  return {
    id: inputNodeId(dataset),
    version: 1,
    reads: {
      datasets: withVersions && dataset !== "versions" ? [dataset, "versions"] : [dataset],
      settings: ["yearEndMonth"],
      nodes: [],
    },
    run({ datasets, settings }) {
      const yem = intSetting(settings, "yearEndMonth");
      const table = datasets[dataset]!;
      const dateCol = table.columns.find((c) => c.role === "date");
      const versioned = table.columns.some((c) => c.name === VERSION_COLUMN);
      const versions = datasets.versions && dataset !== "versions" ? datasets.versions : versioned ? flatVersions(table) : null;

      // Each version resolved, tagged with its name again.
      const resolved: Table["rows"] = [];
      if (versioned && versions) {
        for (const v of versions.rows.map((r) => String(r.Version)).sort()) {
          for (const row of resolveVersion(table, versions, v).rows) resolved.push({ [VERSION_COLUMN]: v, ...row });
        }
      } else {
        resolved.push(...table.rows);
      }

      const columns: Column[] = [];
      if (versioned) columns.push({ name: VERSION_COLUMN, role: "dimension", type: "string" });
      if (dateCol) columns.push({ name: "FY", role: "dimension", type: "string" });
      for (const c of table.columns) {
        if (c.name === VERSION_COLUMN || c === dateCol) continue;
        columns.push(c);
      }
      const rows = resolved.map((r) => {
        const out: Record<string, Cell> = {};
        for (const c of columns) {
          if (c.name === "FY") {
            const d = r[dateCol!.name];
            out.FY = d === null || d === undefined ? ALL_YEARS : fyLabel(financialYearOf(String(d), yem));
          } else out[c.name] = r[c.name] ?? null;
        }
        return out;
      });
      const keyCols = columns.filter((c) => c.role === "dimension" || c.role === "date").map((c) => c.name);
      return {
        name: inputNodeId(dataset),
        columns,
        rows: sumByKey(rows, columns, keyCols, inputNodeId(dataset)),
        ...(table.hierarchies ? { hierarchies: table.hierarchies } : {}),
      };
    },
  };
}

/** The nodes for a set of datasets: the time grid, and an input node for each dataset with fact columns. */
export function inputNodes(datasets: Readonly<Record<string, Table>>): CalcNode[] {
  const withVersions = "versions" in datasets;
  return Object.keys(datasets)
    .sort()
    .filter((name) => datasets[name]!.columns.some((c) => c.role === "fact"))
    .map((name) => inputNode(name, withVersions));
}
