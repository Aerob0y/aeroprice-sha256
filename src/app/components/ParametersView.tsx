/**
 * Parameters, each in its own unit (catalogue C20, #9): a table with one row per parameter and version, and a small
 * line chart per parameter that changes by year, one line per version (the chosen version solid, the others dashed).
 * Rates are never stacked or added to one another.
 */
import { useMemo } from "react";
import type { ChartSpec } from "../../contracts/chart.js";
import type { Table } from "../../contracts/table.js";
import { aggregate, ALL_YEARS, BLANK, naturalSort } from "../../graphing/aggregate.js";
import { isRate, unitWords } from "../../graphing/units.js";
import { Chart } from "./Chart.js";
import { fmtIn } from "./Explorer.js";

const text = (v: unknown) => (v === null || v === undefined ? BLANK : String(v));

/**
 * The parameters table: one row per parameter and set of versions that share the same values (versions inherit, so
 * most parameters are one row, "All versions"), with a value per column: All years first, then each FY.
 */
export function parameterRows(table: Table) {
  const years = [...new Set(table.rows.map((r) => text(r.FY)))].sort((a, b) => (a === ALL_YEARS ? -1 : b === ALL_YEARS ? 1 : naturalSort(a, b)));
  const allVersions = [...new Set(table.rows.map((r) => text(r.Version)))].sort(naturalSort);
  const byKey = new Map<string, { parameter: string; unit: string; version: string; values: Map<string, string> }>();
  for (const r of table.rows) {
    if (r.Value === null || r.Value === undefined) continue;
    const parameter = text(r.Parameter), version = text(r.Version);
    const key = JSON.stringify([parameter, version]);
    const row = byKey.get(key) ?? { parameter, unit: r.Unit === null || r.Unit === undefined ? "" : String(r.Unit), version, values: new Map() };
    row.values.set(text(r.FY), String(r.Value));
    byKey.set(key, row);
  }
  // Versions with the same values for a parameter share one row; the chosen version (Base) leads its group.
  const groups = new Map<string, { parameter: string; unit: string; versions: string[]; values: Map<string, string> }>();
  const lead = (v: string) => (v === "Base" ? 0 : 1);
  const ordered = [...byKey.values()].sort((a, b) => naturalSort(a.parameter, b.parameter) || lead(a.version) - lead(b.version) || naturalSort(a.version, b.version));
  for (const r of ordered) {
    const key = JSON.stringify([r.parameter, r.unit, years.map((y) => r.values.get(y) ?? null)]);
    const g = groups.get(key) ?? { parameter: r.parameter, unit: r.unit, versions: [], values: r.values };
    g.versions.push(r.version);
    groups.set(key, g);
  }
  const rows = [...groups.values()].map((g) => ({
    ...g,
    label: g.versions.length === allVersions.length && allVersions.length > 1 ? "All versions" : g.versions.join(", "),
  }));
  return { years, rows };
}

/** The parameters that change by year (have a dated row): each gets a small line chart. */
export function datedParameters(table: Table): string[] {
  return [...new Set(table.rows.filter((r) => text(r.FY) !== ALL_YEARS && r.Value !== null).map((r) => text(r.Parameter)))].sort(naturalSort);
}

/**
 * The chart spec of one parameter's small chart: by FY, one line per version with its own values (versions with the
 * same values are drawn once, by the first of them), nothing added.
 */
export function parameterSpec(node: string, parameter: string, versions: string[]): ChartSpec {
  return { id: `${node}:${parameter}`, title: parameter, node, measure: "Value", x: "FY", series: null, filters: { Parameter: [parameter], Version: versions }, drill: null, type: "line" };
}

export function ParametersView(props: { table: Table; node: string }) {
  const { table, node } = props;
  const { years, rows } = useMemo(() => parameterRows(table), [table]);
  const charts = useMemo(() => datedParameters(table).map((p) => {
    const groups = rows.filter((r) => r.parameter === p);
    const shared = groups.filter((g) => g.versions.length > 1).map((g) => (g.label === "All versions" ? "Same in every version" : `${g.label}: same values`));
    try {
      return { p, shared, data: aggregate(table, parameterSpec(node, p, groups.map((g) => g.versions[0]!))) };
    } catch {
      return { p, shared, data: null };
    }
  }), [table, node, rows]);
  return (
    <section className="panel parameters-view">
      <h2>Each parameter in its own unit</h2>
      <div className="table-wrap">
        <table className="numbers">
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Unit</th>
              <th>Versions</th>
              {years.map((y) => <th key={y}>{y}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.parameter}|${r.label}`}>
                <td>{r.parameter}</td>
                <td>{isRate(r.unit) ? `% (${r.unit})` : unitWords(r.unit)}</td>
                <td>{r.label}</td>
                {years.map((y) => <td key={y} className="num">{r.values.has(y) ? fmtIn(r.unit)(r.values.get(y)!) : ""}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">A year's own value wins over "All years". Parameters that change by year are drawn below, one line per version.</p>
      <div className="small-charts">
        {charts.map(({ p, data, shared }) => data && <Chart key={p} data={data} type="line" title={p} height={260} context={shared} />)}
      </div>
    </section>
  );
}
