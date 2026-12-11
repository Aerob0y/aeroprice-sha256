/**
 * The Chart options panel (catalogue C25) and a chart drawn with it: series and version pickers, years with a range
 * slider, index from a year, today's dollars, axis range, legend, and the Compare switch. The transforms themselves
 * are in src/graphing/options.ts; this file is the form and the two drawing options (legend, axis) that ECharts
 * applies through the chart's `decorate` hook, so the shared chart code is unchanged.
 */
import type * as echarts from "echarts";
import { useMemo, useState, type ReactNode } from "react";
import type { ChartData, ChartView } from "../../contracts/chart.js";
import { MAX_PICK, optionsSummary, pickedSeries, seriesGroups, toggleSeries, type Shown } from "../../graphing/options.js";
import { Chart, type ChartImageSource } from "./Chart.js";

type Decorate = (option: echarts.EChartsOption, data: ChartData) => echarts.EChartsOption;

/** Legend off and "Auto" axis range, as a change to the ECharts option; undefined when both are at their defaults. */
export function viewDecorate(view: ChartView): Decorate | undefined {
  if (view.legend !== false && view.axis !== "auto") return undefined;
  return (option) => {
    const out = { ...option };
    if (view.legend === false) out.legend = { show: false };
    if (view.axis === "auto") {
      const fit = (a: object) => ({ ...a, scale: true });
      out.yAxis = (Array.isArray(option.yAxis) ? option.yAxis.map(fit) : fit(option.yAxis ?? {})) as NonNullable<echarts.EChartsOption["yAxis"]>;
    }
    return out;
  };
}

const wide = () => typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 900px)").matches;

/** A drop-down button with a tick box per name: at least one stays ticked and at most seven (GRA-OPT-001). */
function Picker(props: { label: string; all: string[]; picked: string[] | null; onChange: (next: string[] | null) => void }) {
  const { all } = props;
  const picked = pickedSeries(props.picked, all);
  const ticked = picked ?? (all.length <= MAX_PICK ? all : []);
  const head = picked ? `${picked[0]}${picked.length > 1 ? ` +${picked.length - 1}` : ""}` : `all (${all.length})`;
  return (
    <details className="picker">
      <summary>{props.label}: {head} ▾</summary>
      <div className="picker-list">
        {all.length > MAX_PICK && <span className="hint">Tick up to {MAX_PICK}</span>}
        {all.map((n) => {
          const on = ticked.includes(n);
          const locked = (on && ticked.length === 1) || (!on && ticked.length >= MAX_PICK);
          return (
            <label key={n} className={locked ? "locked" : undefined}>
              <input type="checkbox" checked={on} disabled={locked} onChange={() => props.onChange(toggleSeries(picked, all, n))} />
              {n}
            </label>
          );
        })}
        {picked && <button className="link" onClick={() => props.onChange(null)}>Show all</button>}
      </div>
    </details>
  );
}

/** One chart with its options panel above it. */
export function ChartPane(props: {
  raw: ChartData;
  shown: Shown;
  view: ChartView;
  onView: (patch: Partial<ChartView>) => void;
  /** Every version in the table, the versions shown, and how to change them; no picker with one version. */
  versions: { all: string[]; selected: string[]; onChange: (next: string[]) => void };
  isYears: boolean;
  canReal: boolean;
  type: "bar" | "stacked" | "line" | "area";
  title: string;
  unitNote?: string | undefined;
  onPick?: ((series: string) => void) | undefined;
  /** Extra controls at the end of the panel (Compare, Link years). */
  extra?: ReactNode;
  /** Versions, drill path and filters in words, for the subtitle (GRA-015). */
  context?: string[] | undefined;
  /** Filled with a way to read the chart for the Download image form (GRA-016). */
  imageSource?: { current: ChartImageSource | null } | undefined;
}) {
  const { raw, shown, view, onView, versions, isYears } = props;
  const [open, setOpen] = useState(wide);
  const groups = seriesGroups(raw);
  const years = isYears ? raw.categories : [];
  const from = view.years?.from ?? years[0] ?? "";
  const to = view.years?.to ?? years[years.length - 1] ?? "";
  const setYears = (f: string, t: string) => onView({ years: f === years[0] && t === years[years.length - 1] ? null : { from: f, to: t } });
  const decorate = useMemo(() => viewDecorate(view), [view.legend, view.axis]); // eslint-disable-line react-hooks/exhaustive-deps
  // The axis keeps the data's own unit (scaled by the house rules, GRA-009) unless the values became an index;
  // today's dollars and a difference are said in the subtitle.
  const indexed = !!shown.unit && shown.unit.startsWith("index");
  const real = shown.unit ? / in (\S+) dollars$/.exec(shown.unit) : null;
  const unit = indexed ? shown.unit : undefined;
  const context = [...(props.context ?? []), real ? `in ${real[1]} dollars` : "", props.unitNote ?? ""].filter(Boolean);

  return (
    <div className="chart-pane">
      <details className="chart-options" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary>{optionsSummary(view, versions.selected, years, isYears)}</summary>
        <div className="chart-options-body">
          {groups.length > 1 && <Picker label="Series" all={groups} picked={view.series ?? null} onChange={(series) => onView({ series })} />}
          {versions.all.length > 1 && (
            <Picker label="Versions" all={versions.all} picked={versions.selected.length === versions.all.length ? null : versions.selected} onChange={(next) => versions.onChange(next ?? versions.all)} />
          )}
          {years.length > 1 && (
            <div className="years">
              <label>From <select value={from} onChange={(e) => setYears(e.target.value, to)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
              <label>to <select value={to} onChange={(e) => setYears(from, e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
              <span className="year-slider">
                <input type="range" aria-label="First year" min={0} max={years.length - 1} value={Math.max(0, years.indexOf(from))} onChange={(e) => setYears(years[Math.min(Number(e.target.value), years.indexOf(to))]!, to)} />
                <input type="range" aria-label="Last year" min={0} max={years.length - 1} value={Math.max(0, years.indexOf(to))} onChange={(e) => setYears(from, years[Math.max(Number(e.target.value), years.indexOf(from))]!)} />
              </span>
            </div>
          )}
          {years.length > 1 && (
            <label>
              <input type="checkbox" checked={!!view.indexFrom} onChange={(e) => onView({ indexFrom: e.target.checked ? from : null })} />
              Show as index from{" "}
              <select value={view.indexFrom ?? from} disabled={!view.indexFrom} onChange={(e) => onView({ indexFrom: e.target.value })}>{years.map((y) => <option key={y}>{y}</option>)}</select>
            </label>
          )}
          {props.canReal && (
            <label>
              <input type="checkbox" checked={!!view.real} onChange={(e) => onView({ real: e.target.checked || undefined })} />
              Today's dollars
            </label>
          )}
          <label>
            Axis{" "}
            <select value={view.axis ?? "zero"} onChange={(e) => onView({ axis: e.target.value === "auto" ? "auto" : undefined })}>
              <option value="zero">Start at zero</option>
              <option value="auto">Auto (fit the data)</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={view.legend !== false} onChange={(e) => onView({ legend: e.target.checked ? undefined : false })} />
            Show legend
          </label>
          {props.extra}
        </div>
      </details>
      {shown.notes.map((n) => <div key={n} className="issue warning">{n}</div>)}
      <Chart data={shown.data} type={props.type} title={props.title} unit={unit} context={context} imageSource={props.imageSource} onPick={props.onPick} decorate={decorate} />
    </div>
  );
}
