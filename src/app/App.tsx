/**
 * The app shell. Holds the model state (with undo), sends it to the engine in the
 * background, and shows one tab per part of the model.
 */
import { useEffect, useMemo, useState } from "react";
import type { ChartSpec } from "../contracts/chart.js";
import { AppState, applyEdit, emptyState, openAppState, toModelState, type Edit } from "../state/app.js";
import { CPI_NODE, fromAddress, toAddress } from "../graphing/options.js";
import { saveAero } from "../storage/aero.js";
import { DataTab } from "./components/DataTab.js";
import { defaultSpec, Explorer } from "./components/Explorer.js";
import { ParametersView } from "./components/ParametersView.js";
import { ViewsTab } from "./components/Views.js";
import { versionedDatasets } from "../graphing/bridge.js";
import { southlakeAppState, southlakeCsvUrls, templateXlsxUrl } from "./southlake.js";
import { tabSections } from "./tabs.js";
import { useEngine } from "./useEngine.js";

export const ENGINE_VERSION = "0.3.0";

type Tab = "start" | "data" | "views" | `ds:${string}` | "charts" | "settings" | "audit";

export function App() {
  const [history, setHistory] = useState<AppState[]>([southlakeAppState()]);
  const state = history[history.length - 1]!;
  // The page address holds the tab and the chart shown on it (GRA-OPT-003), so a link or a reload opens it as it was.
  const [address] = useState(() => fromAddress(typeof location === "undefined" ? "" : location.hash));
  const [tab, setTab] = useState<Tab>(() => (address.tab && /^(start|data|views|charts|settings|audit|ds:.+)$/.test(address.tab) ? (address.tab as Tab) : "start"));
  const [selected, setSelected] = useState<string | null>(null);
  const [specs, setSpecs] = useState<Record<string, ChartSpec>>(() => (address.spec && address.tab === `ds:${address.spec.node}` ? { [address.spec.node]: address.spec } : {}));
  const shownSpec = tab.startsWith("ds:") ? (specs[tab.slice(3)] ?? null) : null;
  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") window.history.replaceState(null, "", toAddress(tab, shownSpec));
  }, [tab, shownSpec]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { model, status } = useMemo(() => toModelState(state), [state]);
  const yearEndMonth = Number(state.settings.yearEndMonth) || undefined;
  const sourceNote = `aeroprice, ${state.name}, engine ${ENGINE_VERSION}`;
  const { result, busy, runMixes } = useEngine(model);
  const versioned = useMemo(() => versionedDatasets(model.datasets), [model]);

  const apply = (e: Edit) => {
    try {
      setError(null);
      setHistory((h) => [...h.slice(-49), applyEdit(h[h.length - 1]!, e, new Date().toISOString())]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const replace = (s: AppState) => {
    setHistory([s]);
    setNotice(null);
    setSpecs({});
    setSelected(null);
  };

  // One tab per result, grouped into sections in the order the model flows (UI-001): inputs, allocation, pricing.
  const sections = tabSections(Object.keys(result?.results ?? {}));
  const current = sections.find((s) => tab.startsWith("ds:") && s.nodes.includes(tab.slice(3)));
  const [lastTab, setLastTab] = useState<Record<string, string>>({});
  const open = (t: Tab) => {
    const s = t.startsWith("ds:") ? sections.find((x) => x.nodes.includes(t.slice(3))) : undefined;
    if (s) setLastTab((l) => ({ ...l, [s.name]: t.slice(3) }));
    setTab(t);
  };

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">aeroprice</strong>
        <span className="model-name">{state.name}</span>
        <span className={busy ? "status busy" : "status"}>{busy ? "Calculating…" : result ? `Up to date · ${result.ms.toFixed(0)} ms` : ""}</span>
        <span className="spacer" />
        <button disabled={history.length < 2} onClick={() => setHistory((h) => h.slice(0, -1))}>Undo</button>
        <button onClick={() => setSaving(true)}>Save .aero</button>
      </header>
      <nav className="tabs" aria-label="Sections">
        <div className="tab-row">
          <TabButton tab="start" cur={tab} set={open}>Start</TabButton>
          <TabButton tab="views" cur={tab} set={open}>Key charts</TabButton>
          {sections.map((sec) => {
            const target = sec.nodes.includes(lastTab[sec.name] ?? "") ? lastTab[sec.name]! : sec.nodes[0]!;
            return (
              <button key={sec.name} className={current === sec ? "tab section active" : "tab section"} onClick={() => open(`ds:${target}`)}>
                {sec.name} <span className="count">{sec.nodes.length}</span>
              </button>
            );
          })}
          <span className="spacer" />
          <TabButton tab="data" cur={tab} set={open}>Data</TabButton>
          <TabButton tab="charts" cur={tab} set={open}>Saved charts ({state.charts.length})</TabButton>
          <TabButton tab="settings" cur={tab} set={open}>Settings</TabButton>
          <TabButton tab="audit" cur={tab} set={open}>Audit</TabButton>
        </div>
        {current && (
          <div className="tab-row sub" aria-label={current.name}>
            <span className="section-label">{current.name}</span>
            {current.nodes.map((n) => <TabButton key={n} tab={`ds:${n}`} cur={tab} set={open}>{nodeTitle(n)}</TabButton>)}
          </div>
        )}
      </nav>
      {error && <div className="issue error banner" onClick={() => setError(null)}>{error}</div>}
      {notice && <div className="issue warning banner" onClick={() => setNotice(null)}>{notice}</div>}
      {result?.error && <div className="issue error banner">Engine: {result.error}</div>}
      {result && Object.entries(result.report.errors).map(([n, m]) => <div key={n} className="issue error banner">{nodeTitle(n)}: {m}</div>)}
      {result && Object.entries(result.report.warnings ?? {}).flatMap(([n, ws]) => ws.map((w, i) => <div key={`${n}-${i}`} className="issue warning banner">{nodeTitle(n)}: {w}</div>))}
      <main>
        {tab === "start" && <StartTab onLoad={(s, note) => { replace(s); setNotice(note ?? null); setTab("data"); }} setError={setError} />}
        {tab === "data" && <DataTab state={state} status={status} apply={apply} selected={selected} onSelect={setSelected} />}
        {tab === "views" && <ViewsTab results={result?.results ?? {}} runMixes={runMixes} versioned={versioned} />}
        {tab.startsWith("ds:") && (() => {
          const node = tab.slice(3);
          const table = result?.results[node];
          if (!table) return <p className="hint">{result?.report.errors[node] ?? "No results for this yet."}</p>;
          const spec = specs[node] ?? defaultSpec(table, node, nodeTitle(node));
          const explorer = <Explorer table={table} spec={spec} yearEndMonth={yearEndMonth} sourceNote={sourceNote} cpi={result?.results[CPI_NODE]} onChange={(s) => setSpecs({ ...specs, [node]: s })} onSave={(s) => apply({ kind: "saveChart", chart: { ...s, id: `${node}:${state.charts.length + 1}:${s.title}` } })} />;
          // Parameters: each in its own unit first (#9), then the free explorer.
          return node === "input:parameters" ? <>{<ParametersView table={table} node={node} />}{explorer}</> : explorer;
        })()}
        {tab === "charts" && (
          <div className="saved">
            {!state.charts.length && <p className="hint">Save a chart from any dataset tab and it appears here, and in the saved file.</p>}
            {state.charts.map((c) => {
              const table = result?.results[c.node];
              return (
                <section key={c.id} className="panel">
                  <div className="row"><span className="spacer" /><button className="link" onClick={() => apply({ kind: "removeChart", id: c.id })}>Remove</button></div>
                  {table ? <Explorer table={table} spec={c} yearEndMonth={yearEndMonth} sourceNote={sourceNote} cpi={result?.results[CPI_NODE]} onChange={(s) => apply({ kind: "saveChart", chart: s })} /> : <p className="hint">The data for this chart is not available.</p>}
                </section>
              );
            })}
          </div>
        )}
        {tab === "settings" && <SettingsTab state={state} apply={apply} />}
        {tab === "audit" && <AuditTab state={state} result={result} />}
      </main>
      {saving && <SaveDialog state={state} onClose={() => setSaving(false)} />}
    </div>
  );
}

const title = (d: string) => d.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const TITLES: Record<string, string> = { asset_roll: "Asset roll-forward", "allocated:asset_roll": "Assets allocated", periods: "Pricing periods", prices: "Prices and revenue", price_build_up: "What's in the price", comparison: "Version comparison", price_path: "Price path and balance" };
function nodeTitle(node: string): string {
  if (TITLES[node]) return TITLES[node];
  if (node.startsWith("input:")) return title(node.slice(6));
  if (node.startsWith("allocated:")) return `${title(node.slice(10))} allocated`;
  return title(node);
}

function TabButton(props: { tab: Tab; cur: Tab; set: (t: Tab) => void; children: React.ReactNode }) {
  return <button className={props.tab === props.cur ? "tab active" : "tab"} onClick={() => props.set(props.tab)}>{props.children}</button>;
}

function StartTab(props: { onLoad: (s: AppState, notice?: string) => void; setError: (e: string | null) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [opening, setOpening] = useState(false);
  async function open() {
    if (!file) return;
    setOpening(true);
    try {
      const { state, added } = await openAppState(await file.text(), password, new Date().toISOString());
      const note = added.length
        ? `This file was saved by an older version, so these settings were added with their defaults (see the Settings tab and the Audit log): ${added.map((a) => `${a.key} = ${String(a.value)}`).join(", ")}`
        : undefined;
      props.onLoad(state, note);
      props.setError(null);
    } catch (e) {
      props.setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(false);
    }
  }
  return (
    <div className="start">
      <section className="panel">
        <h2>Start</h2>
        <div className="row">
          <button className="primary" onClick={() => props.onLoad(southlakeAppState())}>Open Southlake Regional (dummy airport)</button>
          <button onClick={() => props.onLoad(emptyState())}>Start an empty model</button>
        </div>
      </section>
      <section className="panel">
        <h2>Open a saved model</h2>
        <div className="row">
          <input type="file" accept=".aero" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button disabled={!file || !password || opening} onClick={() => void open()}>{opening ? "Opening…" : "Open"}</button>
        </div>
      </section>
      <section className="panel">
        <h2>Templates</h2>
        <p className="hint">Southlake Regional's files, to copy the layout of. Replace the rows with your own and upload them on the Data tab.</p>
        <ul className="templates">
          <li><a href={templateXlsxUrl} download="southlake-templates.xlsx">All templates (xlsx, one sheet per dataset)</a></li>
          {Object.entries(southlakeCsvUrls).sort().map(([path, url]) => {
            const name = path.split("/").pop()!;
            return <li key={name}><a href={url} download={name}>{name}</a></li>;
          })}
        </ul>
      </section>
      <section className="panel">
        <h2>Your data stays on this computer</h2>
        <p className="hint">Files are read and calculated in this browser. Nothing is uploaded to a server. Saved models are encrypted with your password, which cannot be recovered if lost.</p>
      </section>
    </div>
  );
}

function SettingsTab(props: { state: AppState; apply: (e: Edit) => void }) {
  const s = props.state.settings;
  const num = (key: string, label: string, min: number, max: number) => (
    <label key={key}>
      {label}
      <input type="number" min={min} max={max} value={Number(s[key] ?? "")} onChange={(e) => e.target.value && props.apply({ kind: "setSetting", key, value: Number(e.target.value) })} />
    </label>
  );
  const pick = (key: string, label: string, options: [string, string][]) => (
    <label key={key}>
      {label}
      <select value={String(s[key] ?? "")} onChange={(e) => props.apply({ kind: "setSetting", key, value: e.target.value })}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
  return (
    <section className="panel settings">
      <h2>Settings</h2>
      {num("yearEndMonth", "Financial year ends in month (1 to 12)", 1, 12)}
      {num("firstFY", "First financial year", 1990, 2100)}
      {num("lastFY", "Last financial year", 1990, 2100)}
      <label>
        Pricing periods (e.g. PSE4: FY2028-FY2032; PSE5: FY2033-FY2037)
        <input type="text" defaultValue={String(s.pricingPeriods ?? "")} onBlur={(e) => props.apply({ kind: "setSetting", key: "pricingPeriods", value: e.target.value })} />
      </label>
      {pick("cashFlowTiming", "Cash flows arrive", [["mid-year", "Mid-year"], ["end-year", "End of year"], ["days", "Days before year end (disclosure template)"]])}
      {s.cashFlowTiming === "days" && num("revenueDaysBeforeYearEnd", "Revenue arrives this many days before year end", 0, 364)}
      {s.cashFlowTiming === "days" && num("expenditureDaysBeforeYearEnd", "Expenditure is paid this many days before year end", 0, 364)}
      {pick("priceEscalation", "Prices move each year by", [["CPI", "CPI"], ["Flat", "Flat (no change)"]])}
      {pick("firstYearDepreciation", "Capex starts depreciating", [["next-year", "The year after commissioning"], ["half-year", "Half a year in the commissioning year"], ["full-year", "A full year in the commissioning year"]])}
      {num("washupThreshold", "Wash-up: smallest project washed up ($000)", 0, 1e9)}
      {num("washupMinimumMove", "Wash-up: smallest move in commissioning (years)", 1, 50)}
      <label>
        Wash-up: capex groups left out (e.g. Sustaining &amp; Minor Works; separate with ;)
        <input type="text" defaultValue={String(s.washupExcludedGroups ?? "")} onBlur={(e) => props.apply({ kind: "setSetting", key: "washupExcludedGroups", value: e.target.value })} />
      </label>
    </section>
  );
}

function AuditTab(props: { state: AppState; result: ReturnType<typeof useEngine>["result"] }) {
  const { state, result } = props;
  return (
    <div className="audit">
      <section className="panel">
        <h2>Last calculation</h2>
        {result && (
          <ul>
            <li>Took {result.ms.toFixed(1)} ms</li>
            <li>Recalculated: {result.report.ran.join(", ") || "nothing"}</li>
            <li>Reused unchanged: {result.report.reused.join(", ") || "nothing"}</li>
            {Object.entries(result.report.errors).map(([n, m]) => <li key={n} className="issue error">{n}: {m}</li>)}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2>Edit log ({state.log.length})</h2>
        <table className="numbers">
          <thead><tr><th>Time</th><th>Change</th></tr></thead>
          <tbody>
            {[...state.log].reverse().map((l, i) => (
              <tr key={i}><td>{l.at.replace("T", " ").slice(0, 19)}</td><td>{describe(l.edit)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function describe(e: Edit): string {
  switch (e.kind) {
    case "addSource": return `Added dataset ${e.dataset} from ${e.source.fileName}`;
    case "removeSource": return `Removed dataset ${e.dataset}`;
    case "setMarking": return `Changed columns or hierarchies of ${e.dataset}`;
    case "setCell": return `${e.dataset}: row ${e.row + 1}, column ${e.col + 1} set to "${e.value}"`;
    case "addRow": return `${e.dataset}: added a row`;
    case "deleteRow": return `${e.dataset}: deleted row ${e.row + 1}`;
    case "setSetting": return `Setting ${e.key} = ${String(e.value)}`;
    case "saveChart": return `Saved chart "${e.chart.title}"`;
    case "removeChart": return `Removed a chart`;
  }
}

function SaveDialog(props: { state: AppState; onClose: () => void }) {
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    try {
      const text = await saveAero(props.state, p1, ENGINE_VERSION);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${props.state.name.replace(/[^\w -]+/g, "").trim() || "model"}.aero`;
      a.click();
      URL.revokeObjectURL(url);
      props.onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-back" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Save as .aero</h2>
        <p className="hint">The file holds your data, column choices, hierarchies, settings, charts and the edit log, encrypted with this password. A lost password cannot be recovered.</p>
        <input type="password" placeholder="Password (8 or more characters)" value={p1} onChange={(e) => setP1(e.target.value)} />
        <input type="password" placeholder="Repeat password" value={p2} onChange={(e) => setP2(e.target.value)} />
        {err && <div className="issue error">{err}</div>}
        <div className="row">
          <button className="primary" disabled={busy || p1.length < 8 || p1 !== p2} onClick={() => void save()}>{busy ? "Encrypting…" : "Save"}</button>
          <button onClick={props.onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
