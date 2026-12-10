/**
 * Data tab: upload files, mark their columns, build hierarchies, see issues,
 * and edit cells. Every change goes through an Edit so it is logged and saved.
 */
import { useState } from "react";
import type { ColumnMarking, DatasetMarking, Hierarchy } from "../../contracts/marking.js";
import { parseCsv } from "../../inputs/csv.js";
import type { Issue } from "../../inputs/marking.js";
import { datasetName, suggestMarking } from "../../inputs/suggest.js";
import { readXlsx } from "../../inputs/xlsx.js";
import type { AppState, DatasetStatus, Edit } from "../../state/app.js";

const MAX_GRID_ROWS = 200;

export function DataTab(props: { state: AppState; status: Record<string, DatasetStatus>; apply: (e: Edit) => void; selected: string | null; onSelect: (d: string | null) => void }) {
  const { state, status, apply, selected, onSelect } = props;
  const [uploadError, setUploadError] = useState<string | null>(null);
  const names = Object.keys(state.sources).sort();

  async function upload(files: FileList | null) {
    setUploadError(null);
    if (!files) return;
    try {
      for (const file of Array.from(files)) {
        const sheets = /\.xlsx$/i.test(file.name)
          ? (await readXlsx(await file.arrayBuffer())).filter((s) => !/^read ?me$/i.test(s.name)).map((s) => ({ label: `${file.name} › ${s.name}`, name: datasetName(s.name), rows: s.rows }))
          : [{ label: file.name, name: datasetName(file.name), rows: parseCsv(await file.text()) }];
        for (const s of sheets) {
          if (s.rows.length < 2) continue;
          let name = s.name;
          for (let i = 2; state.sources[name]; i++) name = `${s.name}_${i}`;
          apply({ kind: "addSource", dataset: name, source: { fileName: s.label, raw: s.rows, marking: suggestMarking(s.rows, name) } });
          onSelect(name);
        }
      }
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : String(e));
    }
  }

  const src = selected ? state.sources[selected] : undefined;
  return (
    <div className="data-tab">
      <aside className="dataset-list">
        <label className="upload">
          Upload CSV or xlsx
          <input type="file" accept=".csv,.xlsx" multiple onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        </label>
        <p className="hint">Files are read in this browser and never sent anywhere.</p>
        {uploadError && <div className="issue error">{uploadError}</div>}
        <ul>
          {names.map((n) => {
            const st = status[n];
            const errors = st?.issues.filter((i) => i.level === "error").length ?? 0;
            return (
              <li key={n} className={n === selected ? "active" : ""}>
                <button className="link" onClick={() => onSelect(n)}>{n}</button>
                <span className={errors ? "badge bad" : "badge"}>{errors ? `${errors} errors` : `${(state.sources[n]!.raw.length - 1).toLocaleString()} rows`}</span>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="dataset-detail">
        {!src || !selected ? (
          <p className="hint">Pick a dataset on the left, or upload a file.</p>
        ) : (
          <>
            <header className="row">
              <h2>{selected}</h2>
              <span className="hint">from {src.fileName}</span>
              <button className="danger" onClick={() => { apply({ kind: "removeSource", dataset: selected }); onSelect(null); }}>Remove dataset</button>
            </header>
            <Issues issues={status[selected]?.issues ?? []} />
            <MarkingEditor raw={src.raw} marking={src.marking} onChange={(m) => apply({ kind: "setMarking", dataset: selected, marking: m })} />
            <HierarchyEditor marking={src.marking} onChange={(m) => apply({ kind: "setMarking", dataset: selected, marking: m })} />
            <Grid raw={src.raw} dataset={selected} apply={apply} />
          </>
        )}
      </section>
    </div>
  );
}

function Issues({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <div className="issue ok">No problems found.</div>;
  return (
    <div className="issues">
      {issues.slice(0, 50).map((i, k) => (
        <div key={k} className={`issue ${i.level}`}>
          {i.row ? `Row ${i.row}` : "File"}{i.column ? `, ${i.column}` : ""}: {i.message}
        </div>
      ))}
      {issues.length > 50 && <div className="hint">and {issues.length - 50} more</div>}
    </div>
  );
}

function MarkingEditor(props: { raw: string[][]; marking: DatasetMarking; onChange: (m: DatasetMarking) => void }) {
  const { raw, marking } = props;
  const header = raw[0] ?? [];
  const byName = new Map(marking.columns.map((c) => [c.name, c]));
  const update = (name: string, patch: Partial<ColumnMarking>) => {
    const existing = byName.get(name) ?? { name, role: "ignore" as const, type: "string" as const };
    const next = { ...existing, ...patch };
    const columns = header.map((h) => (h === name ? next : byName.get(h))).filter((c): c is ColumnMarking => !!c);
    props.onChange({ ...marking, columns });
  };
  return (
    <details open className="panel">
      <summary>Columns</summary>
      <p className="hint">Mark one date column, the dimensions that identify a row, attributes that describe it, and the facts (numbers) to add up.</p>
      <table className="marking">
        <thead><tr><th>Column</th><th>Role</th><th>Type</th><th>Unit</th><th>Sample</th></tr></thead>
        <tbody>
          {header.map((h, i) => {
            const c = byName.get(h);
            const samples = [...new Set(raw.slice(1, 40).map((r) => r[i] ?? "").filter((v) => v !== ""))].slice(0, 4);
            return (
              <tr key={h}>
                <td>{h}</td>
                <td>
                  <select value={c?.role ?? "ignore"} onChange={(e) => update(h, { role: e.target.value as ColumnMarking["role"] })}>
                    <option value="date">Date</option>
                    <option value="dimension">Dimension</option>
                    <option value="attribute">Attribute</option>
                    <option value="fact">Fact</option>
                    <option value="ignore">Ignore</option>
                  </select>
                </td>
                <td>
                  <select value={c?.type ?? "string"} onChange={(e) => update(h, { type: e.target.value as ColumnMarking["type"] })}>
                    <option value="string">Text</option>
                    <option value="integer">Whole number</option>
                    <option value="decimal">Decimal</option>
                    <option value="date">Date</option>
                  </select>
                </td>
                <td><input value={c?.unit ?? ""} placeholder="e.g. NZD000" onChange={(e) => update(h, e.target.value ? { unit: e.target.value } : { unit: undefined as never })} /></td>
                <td className="hint">{samples.join(" · ")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

function HierarchyEditor(props: { marking: DatasetMarking; onChange: (m: DatasetMarking) => void }) {
  const { marking } = props;
  const dims = marking.columns.filter((c) => c.role === "dimension" && c.name !== "Version").map((c) => c.name);
  const [name, setName] = useState("");
  const [levels, setLevels] = useState<string[]>([]);
  const setHierarchies = (hierarchies: Hierarchy[]) => props.onChange({ ...marking, hierarchies });
  return (
    <details open className="panel">
      <summary>Hierarchies</summary>
      <p className="hint">A hierarchy orders dimension columns from the top level down, e.g. Division › Department › Cost centre. Lower levels may be blank.</p>
      <ul className="hier-list">
        {marking.hierarchies.map((h, i) => (
          <li key={h.name}>
            <strong>{h.name}</strong>: {h.levels.join(" › ")}{" "}
            <button className="link" onClick={() => setHierarchies(marking.hierarchies.filter((_, k) => k !== i))}>remove</button>
          </li>
        ))}
        {!marking.hierarchies.length && <li className="hint">None yet.</li>}
      </ul>
      <div className="row">
        <input placeholder="Hierarchy name" value={name} onChange={(e) => setName(e.target.value)} />
        <span className="hint">Levels, top first:</span>
        {dims.map((d) => (
          <button key={d} className={levels.includes(d) ? "chip on" : "chip"} onClick={() => setLevels(levels.includes(d) ? levels.filter((x) => x !== d) : [...levels, d])}>
            {levels.includes(d) ? `${levels.indexOf(d) + 1}. ` : ""}{d}
          </button>
        ))}
        <button
          disabled={!name.trim() || !levels.length || marking.hierarchies.some((h) => h.name === name.trim())}
          onClick={() => { setHierarchies([...marking.hierarchies, { name: name.trim(), levels }]); setName(""); setLevels([]); }}
        >
          Add hierarchy
        </button>
      </div>
    </details>
  );
}

function Grid(props: { raw: string[][]; dataset: string; apply: (e: Edit) => void }) {
  const { raw, dataset, apply } = props;
  const header = raw[0] ?? [];
  const body = raw.slice(1, MAX_GRID_ROWS + 1);
  return (
    <details className="panel">
      <summary>Rows ({(raw.length - 1).toLocaleString()})</summary>
      <p className="hint">Edit a cell and press Enter or click away. Changes are kept in the model and the original file is untouched.</p>
      <div className="table-wrap">
        <table className="grid">
          <thead><tr><th></th>{header.map((h) => <th key={h}>{h}</th>)}<th></th></tr></thead>
          <tbody>
            {body.map((r, i) => (
              <tr key={i}>
                <td className="hint">{i + 2}</td>
                {r.map((v, c) => (
                  <td key={c}>
                    <input
                      defaultValue={v}
                      key={`${i}:${c}:${v}`}
                      onBlur={(e) => { if (e.target.value !== v) apply({ kind: "setCell", dataset, row: i + 1, col: c, value: e.target.value }); }}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                    />
                  </td>
                ))}
                <td><button className="link" title="Delete row" onClick={() => apply({ kind: "deleteRow", dataset, row: i + 1 })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {raw.length - 1 > MAX_GRID_ROWS && <p className="hint">Showing the first {MAX_GRID_ROWS} rows.</p>}
      <button onClick={() => apply({ kind: "addRow", dataset, cells: [] })}>Add row</button>
    </details>
  );
}
