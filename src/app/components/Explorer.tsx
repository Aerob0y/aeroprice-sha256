/**
 * Explore one result table: pick the measure, the x axis, how to split it
 * (a dimension or a hierarchy you can drill into), the versions and filters,
 * and the chart type. Shows the chart and the numbers behind it.
 */
import { useMemo, useState } from "react";
import type { ChartSpec } from "../../contracts/chart.js";
import type { Table } from "../../contracts/table.js";
import { aggregate, BLANK, drillState, naturalSort, toCsv } from "../../graphing/aggregate.js";
import { Chart } from "./Chart.js";

const fmt = (v: string | null) => (v === null ? "" : Number(v).toLocaleString("en-NZ", { maximumFractionDigits: 2 }));

export function defaultSpec(table: Table, node: string, title: string): ChartSpec {
  if (node === "price_build_up") return priceBuildUpSpec(table, title);
  if (node === "price_path") return pricePathSpec(table, title);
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

/**
 * Preset for "What's in the price" (chart C03, GRA-006): one charge's price stacked by building block, by FY.
 * Revaluation is negative, so it stacks below zero; the stack's total is the price.
 */
export function priceBuildUpSpec(table: Table, title: string): ChartSpec {
  const versions = distinct(table, "Version");
  const version = versions.find((v) => v === "Base") ?? versions[0];
  // The first passenger charge, else the first charge.
  const pax = [...new Set(table.rows.filter((r) => r.Basis === "Passengers").map((r) => String(r.Charge)))].sort(naturalSort);
  const charge = pax[0] ?? distinct(table, "Charge")[0];
  return {
    id: `price_build_up:${Date.now()}`,
    title,
    node: "price_build_up",
    measure: "Part of price",
    x: "FY",
    series: "Block",
    filters: { ...(version ? { Version: [version] } : {}), ...(charge ? { Charge: [charge] } : {}) },
    drill: null,
    type: "stacked",
  };
}

/**
 * Preset for "Balance carried forward" (chart C23, GRA-007): the price path balance by FY, stacked by end point,
 * for the first version on a path other than the model's (else Base, else the first version).
 */
export function pricePathSpec(table: Table, title: string): ChartSpec {
  const onPath = [...new Set(table.rows.filter((r) => r.Target !== "model").map((r) => String(r.Version)))].sort(naturalSort);
  const versions = distinct(table, "Version");
  const version = onPath[0] ?? versions.find((v) => v === "Base") ?? versions[0];
  return {
    id: `price_path:${Date.now()}`,
    title,
    node: "price_path",
    measure: "Closing balance",
    x: "FY",
    series: "End point",
    filters: version ? { Version: [version] } : {},
    drill: null,
    type: "stacked",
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

export function Explorer(props: { table: Table; spec: ChartSpec; onChange: (s: ChartSpec) => void; onSave?: (s: ChartSpec) => void }) {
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

  const set = (patch: Partial<ChartSpec>) => onChange({ ...spec, ...patch });
  const splitValue = spec.drill ? `h:${spec.drill.hierarchy}` : spec.series ? `d:${spec.series}` : "";
  const unit = facts.find((f) => f.name === spec.measure)?.unit;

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
      {data && (
        <Chart
          data={data}
          type={spec.type}
          title={spec.title}
          unit={unit}
          onPick={
            spec.drill && drill && !drill.atBottom
              ? (name) => set({ drill: { ...spec.drill!, path: [...spec.drill!.path.slice(0, drill.levels!.indexOf(drill.seriesColumn!)), name] } })
              : undefined
          }
        />
      )}

      <div className="actions">
        <button onClick={() => data && download(`${spec.title}.csv`, toCsv(data, spec.x), "text/csv")}>Export CSV</button>
        <button onClick={() => setShowTable(!showTable)}>{showTable ? "Hide numbers" : "Show numbers"}</button>
        {props.onSave && <button onClick={() => props.onSave!(spec)}>Save chart to model</button>}
      </div>

      {showTable && data && (
        <div className="table-wrap">
          <table className="numbers">
            <thead>
              <tr>
                <th>{data.seriesColumn ?? ""}</th>
                {data.versions && <th>Version</th>}
                {data.categories.map((c) => <th key={c}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {/* Several versions: one row per series and version, never added together. */}
              {data.series.map((s) => (
                <tr key={s.name}>
                  <td>{s.group ?? s.name}</td>
                  {data.versions && <td>{s.version}</td>}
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
