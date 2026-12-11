/**
 * Explore one result table: pick the measure, the x axis, how to split it
 * (a dimension or a hierarchy you can drill into), the versions and filters,
 * and the chart type. Shows the chart and the numbers behind it.
 */
import { useMemo, useState } from "react";
import type { ChartData, ChartSpec } from "../../contracts/chart.js";
import type { Table } from "../../contracts/table.js";
import { aggregate, BLANK, drillState, naturalSort, toCsv } from "../../graphing/aggregate.js";
import { applyView, besideSpec, isMoney, setBeside, setLinkYears, updateView, viewOf } from "../../graphing/options.js";
import { ChartPane } from "./ChartOptions.js";

const fmt = (v: string | null) => (v === null ? "" : Number(v).toLocaleString("en-NZ", { maximumFractionDigits: 2 }));

export function defaultSpec(table: Table, node: string, title: string): ChartSpec {
  const facts = table.columns.filter((c) => c.role === "fact");
  const dims = table.columns.filter((c) => c.role === "dimension" && c.name !== "Version" && c.name !== "FY");
  const versions = distinct(table, "Version");
  const prefer = versions.find((v) => v === "Base") ?? versions[0];
  const endPoints = table.columns.some((c) => c.name === "End point");
  const h = endPoints ? undefined : table.hierarchies?.[0];
  const pools = node === "allocation" ? distinct(table, "Pool") : [];
  return {
    id: `${node}:${Date.now()}`,
    title,
    node,
    measure: facts[0]?.name ?? "",
    x: table.columns.some((c) => c.name === "FY") ? "FY" : (dims[0]?.name ?? ""),
    series: endPoints ? "End point" : h ? null : (dims.find((d) => d.name !== "FY")?.name ?? null),
    filters: {
      ...(prefer ? { Version: [prefer] } : {}),
      ...(pools[0] ? { Pool: [pools[0]] } : {}),
      // Never stack different units: charge volumes start on passenger charges only.
      ...(node === "charge_volumes" || node === "prices" ? { Basis: ["Passengers"] } : {}),
    },
    drill: h ? { hierarchy: h.name, path: [] } : null,
    // Prices are rates: never stack them.
    type: node === "prices" || node === "periods" ? "line" : "stacked",
  };
}

function distinct(table: Table, col: string): string[] {
  if (!table.columns.some((c) => c.name === col)) return [];
  return [...new Set(table.rows.map((r) => (r[col] === null ? BLANK : String(r[col]))))].sort(naturalSort);
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function Explorer(props: { table: Table; spec: ChartSpec; onChange: (s: ChartSpec) => void; onSave?: (s: ChartSpec) => void; /** The cpi_index result, for Today's dollars (C25). */ cpi?: Table | null | undefined }) {
  const { table, spec, onChange } = props;
  const [showTable, setShowTable] = useState(false);
  const facts = table.columns.filter((c) => c.role === "fact");
  const dims = table.columns.filter((c) => c.role === "dimension" || c.role === "attribute");
  const hierarchies = table.hierarchies ?? [];
  const filterCols = dims.filter((d) => !hierarchies.some((h) => h.levels.includes(d.name)) || d.name === "Version");

  const { data, error, drill } = useMemo(() => {
    try {
      return { data: aggregate(table, spec), drill: drillState(table, spec), error: null };
    } catch (e) {
      return { data: null, drill: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [table, spec]);

  // Chart options (C25): the second chart of Compare, and each chart's own options applied to its sums.
  const twin = useMemo(() => besideSpec(spec), [spec]);
  const twinData = useMemo(() => {
    if (!twin) return null;
    try {
      return { data: aggregate(table, twin), error: null };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [table, twin]);

  const set = (patch: Partial<ChartSpec>) => onChange({ ...spec, ...patch });
  const splitValue = spec.drill ? `h:${spec.drill.hierarchy}` : spec.series ? `d:${spec.series}` : "";
  const unit = facts.find((f) => f.name === spec.measure)?.unit;
  const isYears = spec.x === "FY";
  const allVersions = distinct(table, "Version");
  const versionOf = (d: ChartData, s: ChartSpec) => d.difference?.version ?? d.versions?.primary ?? s.filters.Version?.[0] ?? "Base";
  const show = (d: ChartData, s: ChartSpec, which: "main" | "beside") => applyView(d, viewOf(spec, which), { x: s.x, unit, cpi: props.cpi, version: versionOf(d, s) });
  const shown = data ? show(data, spec, "main") : null;
  const twinShown = twin && twinData?.data ? show(twinData.data, twin, "beside") : null;
  const pane = (which: "main" | "beside", raw: ChartData, s: ChartSpec, sh: NonNullable<typeof shown>) => (
    <ChartPane
      raw={raw}
      shown={sh}
      view={viewOf(spec, which)}
      onView={(patch) => onChange(updateView(spec, which, patch))}
      versions={{
        all: allVersions,
        selected: s.filters.Version ?? allVersions,
        onChange: (next) =>
          which === "main"
            ? set({ filters: { ...spec.filters, Version: next } })
            : onChange({ ...spec, options: { ...spec.options, beside: { ...spec.options!.beside!, versions: next } } }),
      }}
      isYears={isYears}
      canReal={isYears && isMoney(unit) && !!props.cpi}
      type={spec.type}
      title={which === "main" ? spec.title : `${spec.title} (compare)`}
      unitNote={raw.difference ? `change: ${raw.difference.version} less ${raw.difference.baseline}` : undefined}
      onPick={
        spec.drill && drill && !drill.atBottom
          ? (name) => set({ drill: { ...spec.drill!, path: [...spec.drill!.path.slice(0, drill.levels!.indexOf(drill.seriesColumn!)), name] } })
          : undefined
      }
      extra={
        which === "main" && (
          <>
            <label>
              <input type="checkbox" checked={!!twin} onChange={(e) => onChange(setBeside(spec, e.target.checked))} />
              Compare side by side
            </label>
            {twin && (
              <label>
                <input type="checkbox" checked={!!spec.options?.beside?.linkYears} onChange={(e) => onChange(setLinkYears(spec, e.target.checked))} />
                Link years
              </label>
            )}
          </>
        )
      }
    />
  );

  return (
    <div className="explorer">
      <div className="controls">
        <label>
          Measure
          <select value={spec.measure} onChange={(e) => set({ measure: e.target.value })}>
            {facts.map((f) => <option key={f.name}>{f.name}</option>)}
          </select>
        </label>
        <label>
          Across
          <select value={spec.x} onChange={(e) => set({ x: e.target.value })}>
            {dims.map((d) => <option key={d.name}>{d.name}</option>)}
          </select>
        </label>
        <label>
          Split by
          <select
            value={splitValue}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith("h:")) set({ drill: { hierarchy: v.slice(2), path: [] }, series: null });
              else set({ drill: null, series: v ? v.slice(2) : null });
            }}
          >
            <option value="">Nothing (total)</option>
            {hierarchies.map((h) => <option key={h.name} value={`h:${h.name}`}>{h.name} (drill down)</option>)}
            {dims.map((d) => <option key={d.name} value={`d:${d.name}`}>{d.name}</option>)}
          </select>
        </label>
        {distinct(table, "Version").length > 1 && (
          <label>
            Show
            <select value={spec.compare?.baseline ?? ""} onChange={(e) => set({ compare: e.target.value ? { baseline: e.target.value, mode: "difference" } : null })}>
              <option value="">Levels</option>
              {distinct(table, "Version").map((v) => <option key={v} value={v}>Change from {v}</option>)}
            </select>
          </label>
        )}
        <label>
          Chart
          <select value={spec.type} onChange={(e) => set({ type: e.target.value as ChartSpec["type"] })}>
            <option value="stacked">Stacked bars</option>
            <option value="bar">Side-by-side bars</option>
            <option value="line">Lines</option>
            <option value="area">Stacked area</option>
          </select>
        </label>
      </div>

      <div className="filters">
        {filterCols.map((d) => (
          <FilterChips
            key={d.name}
            name={d.name}
            values={distinct(table, d.name)}
            selected={spec.filters[d.name] ?? null}
            onChange={(sel) => {
              const filters = { ...spec.filters };
              if (sel === null) delete filters[d.name];
              else filters[d.name] = sel;
              set({ filters });
            }}
          />
        ))}
      </div>

      {spec.drill && drill && (
        <div className="breadcrumb">
          <button className="link" onClick={() => set({ drill: { ...spec.drill!, path: [] } })}>All {spec.drill.hierarchy}</button>
          {spec.drill.path.map((m, i) => (
            <span key={i}>
              {" › "}
              <button className="link" onClick={() => set({ drill: { ...spec.drill!, path: spec.drill!.path.slice(0, i + 1) } })}>{m}</button>
            </span>
          ))}
          <span className="hint">{drill.atBottom ? " · lowest level" : " · click a bar to drill down"}</span>
        </div>
      )}

      {error && <div className="issue error">{error}</div>}
      <div className={twin ? "compare-grid" : undefined}>
        {data && shown && pane("main", data, spec, shown)}
        {twinData?.error && <div className="issue error">{twinData.error}</div>}
        {twin && twinData?.data && twinShown && pane("beside", twinData.data, twin, twinShown)}
      </div>

      <div className="actions">
        <button onClick={() => shown && download(`${spec.title}.csv`, toCsv(shown.data, spec.x), "text/csv")}>Export CSV</button>
        <button onClick={() => setShowTable(!showTable)}>{showTable ? "Hide numbers" : "Show numbers"}</button>
        {props.onSave && <button onClick={() => props.onSave!(spec)}>Save chart to model</button>}
      </div>

      {showTable && shown && (
        <div className="table-wrap">
          <table className="numbers">
            <thead>
              <tr>
                <th>{shown.data.seriesColumn ?? ""}</th>
                {shown.data.versions && <th>Version</th>}
                {shown.data.categories.map((c) => <th key={c}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {/* Several versions: one row per series and version, never added together. */}
              {shown.data.series.map((s) => (
                <tr key={s.name}>
                  <td>{s.group ?? s.name}</td>
                  {shown.data.versions && <td>{s.version}</td>}
                  {s.values.map((v, i) => <td key={i} className="num">{fmt(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FilterChips(props: { name: string; values: string[]; selected: string[] | null; onChange: (sel: string[] | null) => void }) {
  const { name, values, selected } = props;
  if (values.length < 2 && name !== "Version") return null;
  const isOn = (v: string) => selected === null || selected.includes(v);
  return (
    <div className="chips">
      <span className="chips-label">{name}</span>
      {values.map((v) => (
        <button
          key={v}
          className={isOn(v) ? "chip on" : "chip"}
          onClick={() => {
            const cur = selected ?? values;
            const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
            props.onChange(next.length === values.length ? null : next);
          }}
        >
          {v}
        </button>
      ))}
      {selected !== null && <button className="link" onClick={() => props.onChange(null)}>all</button>}
    </div>
  );
}
