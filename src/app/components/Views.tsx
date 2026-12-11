/**
 * Key charts: the named views from the chart catalogue, each a ready-made chart on the engine's results with its
 * own small set of controls. One version picker and one baseline picker at the top apply to every view. Each view
 * keeps Export CSV and Show numbers, so its sums can be checked.
 */
import type * as echarts from "echarts";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ChartData, ChartSpec } from "../../contracts/chart.js";
import type { Table } from "../../contracts/table.js";
import { aggregate, drillState, naturalSort, toCsv } from "../../graphing/aggregate.js";
import { capexMovedData, FALL, MOVED_THRESHOLD, RISE, TOTAL, washupMovedData, changeSpec, POOL_ASSETS, POOL_OPEX, poolCarriesData, poolRoutes, poolSplitSpec, pricedSharePoolSpec, assetClassSpec, assetClassTable, assetRollData, averagePriceSpec, buildingBlocksData, CLOSING, needsOwnAxis, NEW_CAPEX, OPENING, capexProjectsData, capexTotalData, labelFits, largestProjectsData, MAJOR_PROJECT, distinctValues, OPEX_REAL, opexPerPassengerData, opexShareSpec, opexSpec, PER_PAX_REAL, periodStarts, pricedEndPoints, pricePathSpec, REQUIREMENT, type VersionPick } from "../../graphing/views.js";
import { Chart, OTHER_COLOUR, SERIES_COLOURS } from "./Chart.js";
import type { RunMix, MixedRun } from "../../contracts/run.js";
import { averagePriceMeasure, BRIDGE_FALL, BRIDGE_RISE, BRIDGE_TOTAL, bridgeData, bridgeRuns, CAPEX_EFFECT, capexPaxData, capexPaxRuns, chargePriceMeasure, PASSENGER_EFFECT } from "../../graphing/bridge.js";
import type { RunMixes } from "../useEngine.js";

type Results = Readonly<Record<string, Table>>;
type Option = echarts.EChartsOption;
type Decorate = (option: Option, data: ChartData) => Option;

const fmt = (v: string | null) => (v === null ? "" : Number(v).toLocaleString("en-NZ", { maximumFractionDigits: 2 }));
const seriesList = (o: Option) => (Array.isArray(o.series) ? o.series : o.series ? [o.series] : []) as Record<string, unknown>[];

/**
 * Period boundaries (GRA-PRICE-002): a dotted vertical line at the first year of each pricing period, labelled with the
 * period's name, on the first series so it is drawn once.
 */
export function withPeriodMarks(starts: { period: string; at: string }[]): Decorate {
  return (option, data) => {
    const marks = starts.filter((s) => data.categories.includes(s.at));
    if (!marks.length) return option;
    const series = seriesList(option).map((s, i) =>
      i === 0
        ? {
            ...s,
            markLine: {
              silent: true,
              symbol: "none",
              lineStyle: { type: "dotted", color: "#73726c", width: 1 },
              label: { position: "end", color: "#73726c", formatter: (p: { name?: string }) => p.name ?? "" },
              data: marks.map((m) => ({ xAxis: m.at, name: m.period })),
            },
          }
        : s,
    );
    return { ...option, series } as Option;
  };
}

/** Data labels on the first year of each period, for the chosen (solid) series only. */
export function withPeriodLabels(starts: { period: string; at: string }[], money: (v: number) => string): Decorate {
  const marks = withPeriodMarks(starts);
  return (option, data) => {
    const at = new Set(starts.map((s) => s.at));
    const primary = data.versions?.primary;
    const series = seriesList(marks(option, data)).map((s, i) => {
      const own = data.series[i];
      if (!own || (own.version !== undefined && own.version !== primary)) return s;
      const values = s.data as (number | null)[];
      return {
        ...s,
        data: values.map((v, j) => (v !== null && at.has(data.categories[j]!) ? { value: v, label: { show: true, position: "top", formatter: () => money(v) } } : v)),
      };
    });
    return { ...option, series } as Option;
  };
}

const dollars = (v: number) => `$${v.toFixed(2)}`;
const INK = "#3d3d3a";

/** Apply several decorations in order. */
const chain = (...steps: Decorate[]): Decorate => (option, data) => steps.reduce((o, d) => d(o, data), option);

/** Draw the named series as lines over the bars (not stacked), in one colour; `dashed` ones dashed and thinner. */
export function withLines(lines: { name: string; colour: string; dashed?: boolean; yAxisIndex?: number }[]): Decorate {
  return (option) => {
    const series = seriesList(option).map((s) => {
      const l = lines.find((x) => x.name === s.name);
      if (!l) return s;
      return {
        ...s,
        type: "line",
        stack: undefined,
        z: 5,
        ...(l.yAxisIndex !== undefined ? { yAxisIndex: l.yAxisIndex } : {}),
        itemStyle: { color: l.colour },
        lineStyle: { color: l.colour, width: l.dashed ? 1.5 : 2.5, type: l.dashed ? [8, 4] : "solid" },
        showSymbol: true,
        symbolSize: 6,
      };
    });
    return { ...option, series } as Option;
  };
}

function download(name: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** One view: title, its controls, the chart, and the numbers behind it. */
function ViewCard(props: {
  title: string;
  note?: string;
  controls?: ReactNode;
  data: ChartData | null;
  error?: string | null;
  type: ChartSpec["type"];
  unit?: string | undefined;
  x?: string;
  decorate?: Decorate | undefined;
  fold?: boolean;
  onPick?: ((series: string) => void) | undefined;
  height?: number;
  /** Shown under the chart (e.g. a small table). */
  extra?: ReactNode;
}) {
  const [numbers, setNumbers] = useState(false);
  const { data } = props;
  return (
    <section className="panel view">
      {props.controls && <div className="controls">{props.controls}</div>}
      {props.error && <div className="issue error">{props.error}</div>}
      {!data && !props.error && <p className="hint">No results for this view yet.</p>}
      {data && (
        <Chart data={data} type={props.type} title={props.title} unit={props.unit} decorate={props.decorate} fold={props.fold ?? true} onPick={props.onPick} height={props.height ?? 380} />
      )}
      {data && props.extra}
      {props.note && <p className="hint">{props.note}</p>}
      {data && (
        <div className="actions">
          <button onClick={() => download(`${props.title}.csv`, toCsv(data, props.x ?? "FY"))}>Export CSV</button>
          <button onClick={() => setNumbers(!numbers)}>{numbers ? "Hide numbers" : "Show numbers"}</button>
        </div>
      )}
      {numbers && data && <Numbers data={data} />}
    </section>
  );
}

function Numbers({ data }: { data: ChartData }) {
  return (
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
  );
}

function Pick(props: { label: string; value: string; options: string[]; onChange: (v: string) => void; none?: string }) {
  return (
    <label>
      {props.label}
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)}>
        {props.none !== undefined && <option value="">{props.none}</option>}
        {props.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

/** Aggregate safely: a view with a missing node or column shows a message instead of breaking the page. */
function useAggregate(table: Table | undefined, spec: ChartSpec): { data: ChartData | null; error: string | null } {
  return useMemo(() => {
    if (!table) return { data: null, error: null };
    try {
      return { data: aggregate(table, spec), error: null };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [table, spec]);
}

const unitOf = (table: Table | undefined, measure: string) => table?.columns.find((c) => c.name === measure)?.unit;

// ---------------------------------------------------------------- Prices

/** C01: price per unit over time, one line per charge, period starts marked. */
function PricePath({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results.prices;
  const bases = table ? distinctValues(table, "Basis") : [];
  const [basis, setBasis] = useState("Passengers");
  const chosen = bases.includes(basis) ? basis : (bases[0] ?? basis);
  const spec = useMemo(() => pricePathSpec(pick, chosen), [pick, chosen]);
  const { data, error } = useAggregate(table, spec);
  const decorate = useMemo(() => (table ? withPeriodMarks(periodStarts(table)) : undefined), [table]);
  return (
    <ViewCard
      title="Price per unit"
      controls={<Pick label="Charged per" value={chosen} options={bases} onChange={setBasis} />}
      data={data}
      error={error}
      type="line"
      unit={`$ per ${chosen === "Passengers" ? "passenger" : chosen === "MCTOW" ? "tonne MCTOW" : chosen === "Movements" ? "movement" : chosen}`}
      decorate={decorate}
      note="Dotted lines mark the first year of each pricing period. One basis at a time, so units never mix."
    />
  );
}

/** C02: average price per passenger, from the average_price node. */
function AveragePrice({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results.average_price;
  const spec = useMemo(() => averagePriceSpec(pick), [pick]);
  const { data, error } = useAggregate(table, spec);
  const decorate = useMemo(() => (table ? withPeriodLabels(periodStarts(table), dollars) : undefined), [table]);
  return (
    <ViewCard
      title="Average price per passenger"
      data={data}
      error={error}
      type="line"
      unit="$ per passenger · passenger charges weighted by their passengers"
      decorate={decorate}
      note="Revenue of all passenger charges over their passengers, by year (calculation node average_price)."
    />
  );
}

// ---------------------------------------------------------------- Price bridge and capex against passengers (C05, C06)

/** Ask the engine worker for mixed runs (ENG-019) and keep the newest answer; null while none is asked for. */
function useMixRuns(runMixes: RunMixes | undefined, channel: string, mixes: RunMix[] | null, nodes: string[]) {
  const [state, setState] = useState<{ key: string; runs: MixedRun[] | null; error: string | null }>({ key: "", runs: null, error: null });
  const key = mixes ? JSON.stringify(mixes) : "";
  useEffect(() => {
    if (!runMixes || !mixes) return;
    let live = true;
    setState({ key, runs: null, error: null });
    void runMixes(channel, mixes, nodes).then((m) => {
      if (!live || m.cancelled) return;
      setState({ key, runs: m.error ? null : m.runs, error: m.error ?? null });
    });
    return () => {
      live = false;
    };
  }, [runMixes, channel, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = state.key === key;
  return { runs: current ? state.runs : null, error: current ? state.error : null, busy: !!mixes && !!runMixes && (!current || (!state.runs && !state.error)) };
}

const signedDollars = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}$${Math.abs(v).toFixed(Math.abs(v) < 0.01 && v !== 0 ? 4 : 2)}`;

/**
 * C05 drawing: a waterfall. The first and last bars (series "Price") are totals from zero in a dark colour; each step
 * floats on an invisible base from the level before it to the level after it, rises and falls in their own colours,
 * with signed labels and no legend.
 */
export const bridgeDecorate: Decorate = (option, data) => {
  const valueOf = (name: string, i: number) => {
    const v = data.series.find((s) => s.name === name)?.values[i];
    return v === null || v === undefined ? null : Number(v);
  };
  let level = 0;
  const base: (number | null)[] = [];
  const heights = new Map<string, (number | null)[]>([[BRIDGE_TOTAL, []], [BRIDGE_RISE, []], [BRIDGE_FALL, []]]);
  data.categories.forEach((_, i) => {
    const total = valueOf(BRIDGE_TOTAL, i);
    const step = valueOf(BRIDGE_RISE, i) ?? valueOf(BRIDGE_FALL, i);
    for (const h of heights.values()) h.push(null);
    if (total !== null) {
      level = total;
      base.push(0);
      heights.get(BRIDGE_TOTAL)![i] = total;
    } else if (step !== null) {
      base.push(Math.min(level, level + step));
      heights.get(step < 0 ? BRIDGE_FALL : BRIDGE_RISE)![i] = Math.abs(step);
      level += step;
    } else base.push(null);
  });
  const colours: Record<string, string> = { [BRIDGE_TOTAL]: INK, [BRIDGE_RISE]: SERIES_COLOURS[1]!, [BRIDGE_FALL]: SERIES_COLOURS[0]! };
  const series = [
    { name: "base", type: "bar", stack: "bridge", data: base, silent: true, itemStyle: { color: "transparent" }, tooltip: { show: false } },
    ...seriesList(option)
      .filter((s) => heights.has(String(s.name)))
      .map((s) => {
        const name = String(s.name);
        return {
          ...s,
          type: "bar",
          stack: "bridge",
          barMaxWidth: 64,
          data: heights.get(name),
          itemStyle: { ...(s.itemStyle as object), color: colours[name], borderRadius: 0 },
          label: {
            show: true,
            position: "top",
            color: INK,
            formatter: (p: { dataIndex: number }) => {
              const v = valueOf(name, p.dataIndex);
              return v === null ? "" : name === BRIDGE_TOTAL ? dollars(v) : signedDollars(v);
            },
          },
        };
      }),
  ];
  return {
    ...option,
    series,
    legend: { show: false },
    tooltip: {
      trigger: "item",
      formatter: (p: { seriesName?: string; dataIndex: number; name?: string }) => {
        const v = valueOf(String(p.seriesName), p.dataIndex);
        return v === null ? "" : `${escapeHtml(p.name ?? "")}: ${p.seriesName === BRIDGE_TOTAL ? dollars(v) : signedDollars(v)}`;
      },
    },
    xAxis: { ...(option.xAxis as object), axisLabel: { interval: 0, width: 110, overflow: "break" } },
    yAxis: { ...(option.yAxis as object), scale: true },
    dataZoom: [],
  } as Option;
};

const AVERAGE = "Average price per passenger";

interface MixViewProps {
  results: Results;
  pick: VersionPick;
  runMixes?: RunMixes | undefined;
  versioned: string[];
}

/** C05: why the price moved from the baseline to the chosen version, one cause at a time, on mixed runs. */
function PriceBridge({ results, pick, runMixes, versioned }: MixViewProps) {
  const charges = results.prices ? distinctValues(results.prices, "Charge") : [];
  const years = results.average_price ? distinctValues(results.average_price, "FY") : results.prices ? distinctValues(results.prices, "FY") : [];
  const [what, setWhat] = useState(AVERAGE);
  const [year, setYear] = useState("");
  const chosen = what === AVERAGE || charges.includes(what) ? what : AVERAGE;
  const fy = years.includes(year) ? year : (years[0] ?? "");
  const a = pick.baseline;
  const runs = useMemo(() => (a ? bridgeRuns(a, pick.version, versioned) : null), [a, pick.version, versioned]);
  const mixes = useMemo(() => (runs ? runs.map((r) => r.mix) : null), [runs]);
  const asked = useMixRuns(runMixes, "bridge", mixes, ["average_price", "prices"]);
  const { data, error } = useBuilt(() => {
    if (!runs || !asked.runs || !fy) return null;
    return bridgeData(runs, asked.runs.map((r) => r.results), chosen === AVERAGE ? averagePriceMeasure(fy) : chargePriceMeasure(chosen, fy), pick.version);
  }, [runs, asked.runs, chosen, fy, pick.version]);
  const hint = !runMixes ? "Mixed runs are not available here." : !a ? "Choose a baseline at the top: the bridge goes from the baseline's price to the chosen version's." : asked.busy ? "Running the model once per step…" : "";
  return (
    <ViewCard
      title="Price bridge"
      controls={
        <>
          <Pick label="Price" value={chosen} options={[AVERAGE, ...charges]} onChange={setWhat} />
          <Pick label="Year" value={fy} options={years} onChange={setYear} />
        </>
      }
      data={data}
      error={error ?? asked.error}
      type="stacked"
      unit={a ? `${chosen === AVERAGE ? "$ per passenger" : `$ per unit · ${chosen}`} · ${fy} · from ${a} to ${pick.version}, one cause at a time` : undefined}
      decorate={bridgeDecorate}
      fold={false}
      x="Step"
      note={data ? "Each step takes that input (and every one before it) from the chosen version and re-prices the model, so the size of a step depends on the order. The steps add up exactly to the change." : hint}
    />
  );
}

const effectText = (v: string | null) => (v === null ? "–" : signedDollars(Number(v)));

/** C06: the average price per passenger with capex and traffic each from the chosen version or the baseline. */
function CapexPax({ results, pick, runMixes }: MixViewProps) {
  const b = pick.baseline;
  const runs = useMemo(() => (b ? capexPaxRuns(pick.version, b) : null), [b, pick.version]);
  const mixes = useMemo(() => (runs ? runs.map((r) => r.mix) : null), [runs]);
  const asked = useMixRuns(runMixes, "capex-pax", mixes, ["average_price"]);
  const built = useMemo(() => {
    try {
      return { data: runs && asked.runs ? capexPaxData(runs, asked.runs.map((r) => r.results)) : null, error: null };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [runs, asked.runs]);
  const decorate = useMemo<Decorate>(() => (option) => {
    const styles = runs ? runs.map((r) => ({ name: r.name, colour: r.cell.startsWith("this capex") ? SERIES_COLOURS[0]! : OTHER_COLOUR, dashed: r.cell.endsWith("baseline traffic") })) : [];
    const series = seriesList(option).map((s) => {
      const st = styles.find((x) => x.name === s.name);
      return st ? { ...s, itemStyle: { color: st.colour }, lineStyle: { color: st.colour, width: 2, type: st.dashed ? [8, 4] : "solid" } } : s;
    });
    return { ...option, series, yAxis: { ...(option.yAxis as object), scale: true } } as Option;
  }, [runs]);
  const starts = results.average_price ? periodStarts(results.average_price).map((p) => p.at) : [];
  const effects = built.data?.effects;
  const shownYears = effects ? (effects.categories.filter((c) => starts.includes(c)).length ? effects.categories.filter((c) => starts.includes(c)) : effects.categories) : [];
  const extra = effects ? (
    <div className="table-wrap">
      <table className="numbers">
        <thead>
          <tr><th>$ per passenger</th>{shownYears.map((y) => <th key={y}>{y}</th>)}</tr>
        </thead>
        <tbody>
          {effects.series.map((s) => (
            <tr key={s.name}>
              <td>{s.name}</td>
              {shownYears.map((y) => <td key={y} className="num">{effectText(s.values[effects.categories.indexOf(y)] ?? null)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : null;
  const hint = !runMixes ? "Mixed runs are not available here." : !b ? "Choose a baseline at the top to split the change into a capex effect and a passenger effect." : asked.busy ? "Running the model four times…" : "";
  return (
    <ViewCard
      title="Capex against passengers"
      data={built.data?.lines ?? null}
      error={built.error ?? asked.error}
      type="line"
      unit={b ? `$ per passenger · capex and traffic each from ${pick.version} or ${b}, everything else from ${pick.version} · grey: ${b} capex · dashed: ${b} traffic` : undefined}
      decorate={decorate}
      fold={false}
      extra={extra}
      note={built.data ? `${PASSENGER_EFFECT}: (${pick.version} capex, ${pick.version} traffic) less (${pick.version} capex, ${b} traffic). ${CAPEX_EFFECT}: (${pick.version} capex, ${pick.version} traffic) less (${b} capex, ${pick.version} traffic). The table shows the first year of each pricing period.` : hint}
    />
  );
}

// ---------------------------------------------------------------- Required revenue

/** Run a pure view builder safely: a missing node or column shows a message instead of breaking the page. */
function useBuilt(build: () => ChartData | null, deps: unknown[]): { data: ChartData | null; error: string | null } {
  return useMemo(() => {
    try {
      return { data: build(), error: null };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

const ALL_PRICED = "";

/** C04: the revenue requirement stacked by building block, the requirement as a line on top, baseline dashed. */
function RequiredRevenue({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results.building_blocks;
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const ends = table ? distinctValues(table, "End point") : [];
  const [end, setEnd] = useState(ALL_PRICED);
  const chosen = end !== ALL_PRICED && ends.includes(end) ? end : ALL_PRICED;
  const { data, error } = useBuilt(() => (table ? buildingBlocksData(table, pick, chosen === ALL_PRICED ? priced : [chosen]) : null), [table, pick, chosen, priced]);
  const decorate = useMemo(
    () => withLines([{ name: REQUIREMENT, colour: INK }, ...(pick.baseline ? [{ name: `${REQUIREMENT} (${pick.baseline})`, colour: INK, dashed: true }] : [])]),
    [pick.baseline],
  );
  return (
    <ViewCard
      title="Required revenue by building block"
      controls={<Pick label="End point" value={chosen} options={ends} onChange={setEnd} none={`All priced end points (${priced.length})`} />}
      data={data}
      error={error}
      type="stacked"
      unit={`$000 · ${chosen === ALL_PRICED ? "priced end points" : chosen} · revaluation below zero${pick.baseline ? " · dashed: baseline requirement" : ""}`}
      decorate={decorate}
      fold={false}
      note="The bars add up to the revenue requirement line in every year. Priced end points are those a charge recovers."
    />
  );
}

// ---------------------------------------------------------------- Opex

/** C09: opex by division, priced only or all, click a bar to drill into the cost structure. */
function OpexByDivision({ results, pick }: { results: Results; pick: VersionPick }) {
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const [scope, setScope] = useState<"Priced opex" | "All opex">("Priced opex");
  const [path, setPath] = useState<string[]>([]);
  const isPriced = scope === "Priced opex";
  const table = isPriced ? results["allocated:opex"] : results["input:opex"];
  const spec = useMemo(() => opexSpec(pick, isPriced ? priced : null, path), [pick, isPriced, priced, path]);
  const { data, error } = useAggregate(table, spec);
  const state = useMemo(() => {
    try {
      return table ? drillState(table, spec) : null;
    } catch {
      return null;
    }
  }, [table, spec]);
  const depth = state?.levels ? state.levels.indexOf(state.seriesColumn!) : 0;
  const onPick = state && !state.atBottom && data ? (name: string) => {
    const s = data.series.find((x) => x.name === name);
    setPath([...path.slice(0, depth), s?.group ?? name]);
  } : undefined;
  return (
    <ViewCard
      title={isPriced ? "Priced opex by division" : "All opex by division"}
      controls={
        <>
          <Pick label="Show" value={scope} options={["Priced opex", "All opex"]} onChange={(v) => setScope(v as typeof scope)} />
          <span className="crumbs">
            <button className="link" onClick={() => setPath([])}>All divisions</button>
            {path.map((m, i) => (
              <span key={i}> › <button className="link" onClick={() => setPath(path.slice(0, i + 1))}>{m}</button></span>
            ))}
            <span className="hint">{state?.atBottom ? " · lowest level" : " · click a bar to drill down"}</span>
          </span>
        </>
      }
      data={data}
      error={error}
      type="stacked"
      unit={`$000 · ${isPriced ? "opex allocated to priced end points" : "all opex, before allocation"}`}
      onPick={onPick}
    />
  );
}

const percent = (v: number) => `${(v * 100).toFixed(Math.abs(v) < 0.01 && v !== 0 ? 2 : 1)}%`;

/** Show a 0-1 share as a percentage on the axis and in the tooltip. */
const asPercent: Decorate = (option) => ({
  ...option,
  yAxis: { ...(option.yAxis as object), axisLabel: { formatter: percent } },
  tooltip: { ...(option.tooltip as object), valueFormatter: (v: unknown) => (v === null || v === undefined ? "–" : percent(Number(v))) },
}) as Option;

/** C10: priced share of each division's opex over time, from the `opex_share` node. */
function OpexShare({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results.opex_share;
  const spec = useMemo(() => opexShareSpec(pick), [pick]);
  const { data, error } = useAggregate(table, spec);
  return (
    <ViewCard
      title="Priced share of opex"
      data={data}
      error={error}
      type="line"
      unit="% of each division's opex that reaches priced end points"
      decorate={asPercent}
      note="A year with no opex in a division shows a gap. Calculation node opex_share."
    />
  );
}

/** Two value axes: left for $ per passenger, right for $000. */
const twoAxes: Decorate = (option) => {
  const left = option.yAxis as object;
  return { ...option, yAxis: [{ ...left }, { ...left, position: "right" }] } as Option;
};

/** C11: opex per passenger, nominal and in first-year dollars, and priced opex in first-year dollars on the right. */
function OpexPerPassenger({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results.opex_per_passenger;
  const { data, error } = useBuilt(() => (table ? opexPerPassengerData(table, pick.version) : null), [table, pick.version]);
  const decorate = useMemo(
    () => chain(twoAxes, withLines([{ name: PER_PAX_REAL, colour: SERIES_COLOURS[0]!, dashed: true }, { name: OPEX_REAL, colour: SERIES_COLOURS[1]!, yAxisIndex: 1 }])),
    [],
  );
  return (
    <ViewCard
      title="Opex per passenger, nominal and real"
      data={data}
      error={error}
      type="line"
      unit={`${pick.version} · priced opex · dashed: first-year dollars · right axis: priced opex in first-year $000`}
      decorate={decorate}
      fold={false}
      note="Real values divide by the CPI index, 1 in the first model year (calculation nodes cpi_index and opex_per_passenger)."
    />
  );
}

// ---------------------------------------------------------------- Capex

/** Dark text on light fills, white on dark ones. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#1f1f1e" : "#ffffff";
}

const HATCH = { symbol: "rect", dashArrayX: [1, 0], dashArrayY: [2, 4], rotation: -0.785, color: "rgba(255,255,255,0.55)" };

/**
 * C12 drawing: wide bars, smaller projects hatched (ECharts decal), a major project's name inside its segment when it
 * fits (GRA-CAPEX-003), and a legend of groups only.
 */
function capexDecorate(minor: string[], plotHeight: number): Decorate {
  return (option, data) => {
    const isMinor = new Set(minor);
    const totals = data.categories.map((_, i) => data.series.reduce((t, s) => t + (s.group && s.values[i] ? Math.max(0, Number(s.values[i])) : 0), 0));
    const tallest = Math.max(0, ...totals);
    const firstOfGroup = new Map<string, string>();
    for (const s of data.series) if (s.group && !firstOfGroup.has(s.group)) firstOfGroup.set(s.group, s.name);
    const groupByName = new Map([...firstOfGroup].map(([g, n]) => [n, g]));
    const series = seriesList(option).map((s) => {
      const own = data.series.find((x) => x.name === s.name);
      if (!own?.group) return s;
      const colour = ((s.itemStyle as { color?: string } | undefined)?.color) ?? INK;
      const style = { ...(s.itemStyle as object), ...(isMinor.has(own.name) ? { decal: HATCH } : {}) };
      const values = s.data as (number | null)[];
      return {
        ...s,
        barMaxWidth: 140,
        barCategoryGap: "20%",
        itemStyle: style,
        data: isMinor.has(own.name)
          ? values
          : values.map((v) => (v !== null && labelFits(v, tallest, plotHeight) ? { value: v, label: { show: true, position: "inside", color: textOn(colour), overflow: "truncate", width: 120, formatter: () => own.name } } : v)),
      };
    });
    const legend = { ...(option.legend as object), data: [...firstOfGroup.values(), ...data.series.filter((s) => !s.group).map((s) => s.name)], formatter: (n: string) => groupByName.get(n) ?? n };
    return { ...option, series, legend } as Option;
  };
}

/** C12: capex by year and project, major projects named, the rest of each group hatched; the baseline total dashed. */
function CapexByProject({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results["input:capex"];
  const [threshold, setThreshold] = useState(MAJOR_PROJECT);
  const height = 460;
  const plotHeight = height - 56 - 80;
  const { data, error } = useBuilt(() => {
    if (!table) return null;
    const own = capexProjectsData(table, pick.version, /^\d+(\.\d+)?$/.test(threshold) ? threshold : MAJOR_PROJECT);
    if (!pick.baseline) return { ...own.data, minor: own.minor };
    const base = capexTotalData(table, pick.baseline);
    const categories = [...new Set([...own.data.categories, ...base.categories])].sort(naturalSort);
    const at = (d: ChartData, values: (string | null)[]) => categories.map((c) => (d.categories.includes(c) ? (values[d.categories.indexOf(c)] ?? null) : null));
    return {
      ...own.data,
      categories,
      series: [...own.data.series.map((s) => ({ ...s, values: at(own.data, s.values) })), { name: `Total (${pick.baseline})`, values: at(base, base.series[0]?.values ?? []) }],
      minor: own.minor,
    };
  }, [table, pick, threshold]);
  const minor = (data as { minor?: string[] } | null)?.minor ?? [];
  const decorate = useMemo(
    () => chain(capexDecorate(minor, plotHeight), withLines(pick.baseline ? [{ name: `Total (${pick.baseline})`, colour: INK, dashed: true }] : [])),
    [minor.join("|"), plotHeight, pick.baseline], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <ViewCard
      title="What's being built"
      controls={
        <label>
          Name projects from ($000)
          <input type="number" min="0" step="500" value={threshold} onChange={(e) => setThreshold(e.target.value)} style={{ width: "7em" }} />
        </label>
      }
      data={data}
      error={error}
      type="stacked"
      unit={`$000 by year of spend · ${pick.version} · colours: project group · hatched: smaller projects${pick.baseline ? " · dashed: baseline total" : ""}`}
      decorate={decorate}
      fold={false}
      height={height}
      note={`Projects of $${Number(threshold || MAJOR_PROJECT) / 1000}m or more over the years shown, or marked in an optional "Call out" column of capex, are named. Only years with capex are shown.`}
    />
  );
}

/** Horizontal bars: categories down the side, largest at the top, long names cut with an ellipsis. */
const horizontal: Decorate = (option) => {
  const cat = option.xAxis as Record<string, unknown>;
  const val = option.yAxis as Record<string, unknown>;
  return {
    ...option,
    xAxis: { ...val },
    yAxis: { ...cat, inverse: true, axisLabel: { width: 220, overflow: "truncate" } },
    dataZoom: [],
    grid: { ...(option.grid as object), bottom: 48 },
  } as Option;
};

/** C13: the twelve largest projects, total and priced part. */
function LargestProjects({ results, pick }: { results: Results; pick: VersionPick }) {
  const capex = results["input:capex"];
  const allocated = results["allocated:capex"];
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const { data, error } = useBuilt(() => (capex ? largestProjectsData(capex, allocated, pick.version, priced) : null), [capex, allocated, pick.version, priced]);
  return (
    <ViewCard
      title="Largest projects"
      data={data}
      error={error}
      type="bar"
      unit={`$000 over all years · ${pick.version} · priced: allocated to end points a charge recovers`}
      decorate={horizontal}
      fold={false}
      x="Project"
      height={460}
    />
  );
}

/** "+$1.6m" / "-$0.4m" from a $000 value, for the bar labels of C14. */
const signedMillions = (v: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}$${Math.abs(v / 1000).toLocaleString("en-NZ", { maximumFractionDigits: Math.abs(v) < 100 ? 3 : 1 })}m`;
const MOVED_COLOURS: Record<string, string> = { [FALL]: SERIES_COLOURS[0]!, [RISE]: SERIES_COLOURS[1]!, [TOTAL]: INK };

/**
 * C14 drawing: falls, rises and the total share one stack (one bar per category), each in its own colour, a signed
 * label on every bar, and the project names at the bottom of the plot so bars below zero do not hide them.
 */
export const movedDecorate: Decorate = (option) => {
  const series = seriesList(option).map((s) => {
    const colour = MOVED_COLOURS[String(s.name)];
    if (!colour) return s;
    return {
      ...s,
      stack: "moved",
      barMaxWidth: 48,
      itemStyle: { ...(s.itemStyle as object), color: colour, borderRadius: 0 },
      label: { show: true, position: "top", color: INK, fontSize: 11, formatter: (p: { value?: unknown }) => (p.value === null || p.value === undefined ? "" : signedMillions(Number(p.value))) },
    };
  });
  const x = option.xAxis as Record<string, unknown>;
  return {
    ...option,
    series,
    xAxis: { ...x, axisLine: { ...(x.axisLine as object), onZero: false }, axisLabel: { interval: 0, rotate: 30, width: 200, overflow: "truncate" } },
    yAxis: { ...(option.yAxis as object), splitLine: { show: true, lineStyle: { color: "#e4e2da" } } },
    dataZoom: [],
  } as Option;
};

const PLAIN = "Capex amount";
const WASHED = "Value at next reset (wash-up)";

/**
 * C14: which projects' capex changed between this version and the baseline (plain difference of input:capex), or
 * each moved project's wash-up carried to the next reset (washup node), sorted low to high with a total bar.
 */
function CapexMoved({ results, pick }: { results: Results; pick: VersionPick }) {
  const capex = results["input:capex"];
  const washup = results.washup;
  const [measure, setMeasure] = useState(PLAIN);
  const [byYear, setByYear] = useState(true);
  const [threshold, setThreshold] = useState(MOVED_THRESHOLD);
  const limit = /^\d+(\.\d+)?$/.test(threshold) ? threshold : MOVED_THRESHOLD;
  const plain = measure === PLAIN;
  const { data, error } = useBuilt(
    () => (plain ? (capex ? capexMovedData(capex, pick, byYear, limit) : null) : washup ? washupMovedData(washup, pick.version, byYear, limit) : null),
    [plain, capex, washup, pick, byYear, limit],
  );
  const washed = !plain && data ? (data as ReturnType<typeof washupMovedData>) : null;
  const small = (data as { small?: number } | null)?.small ?? 0;
  const what = plain
    ? pick.baseline ? `${pick.version} less ${pick.baseline}` : ""
    : washed ? `${pick.version} washed up against ${washed.base ?? "its base"} · carried to ${washed.dueFrom.join(", ")}` : "";
  const hint = plain
    ? pick.baseline ? null : "Choose a baseline at the top to see which projects changed."
    : washup ? (washed ? null : `${pick.version} has no wash-up: it is not a priced version with a comparison base.`) : "No wash-up results (the model needs a versions dataset with parents).";
  return (
    <ViewCard
      title="Capex moved between versions"
      controls={
        <>
          <Pick label="Show" value={measure} options={washup ? [PLAIN, WASHED] : [PLAIN]} onChange={setMeasure} />
          <label>
            <input type="checkbox" checked={byYear} onChange={(e) => setByYear(e.target.checked)} /> One bar per project and year
          </label>
          <label>
            Bar from ($000)
            <input type="number" min="0" step="50" value={threshold} onChange={(e) => setThreshold(e.target.value)} style={{ width: "6em" }} />
          </label>
        </>
      }
      data={data}
      error={error}
      type="bar"
      unit={`$000 · ${what}${plain ? "" : " · positive: refund to users"}`}
      decorate={movedDecorate}
      fold={false}
      x={byYear ? "Project and year" : "Project"}
      height={460}
      note={!data ? (hint ?? "") : `Sorted low to high; the total includes ${small ? `${small} change${small === 1 ? "" : "s"} of $${Number(limit) / 1000}m or less without a bar of ${small === 1 ? "its" : "their"} own` : "every change"}.${plain ? "" : " Each project's bar moves it alone; the total moves them all together (calculation node washup), so the bars need not add to it."}`}
    />
  );
}

// ---------------------------------------------------------------- Assets

/** Keep the named series in the data (numbers, CSV, tooltip) but do not draw them or list them in the legend. */
export function withHidden(names: string[]): Decorate {
  return (option, data) => {
    const series = seriesList(option).map((s) =>
      names.includes(String(s.name)) ? { ...s, type: "line", stack: undefined, symbol: "none", showSymbol: false, lineStyle: { opacity: 0 }, itemStyle: { opacity: 0 }, silent: true } : s,
    );
    const legend = { ...(option.legend as object), data: data.series.map((s) => s.name).filter((n) => !names.includes(n)) };
    return { ...option, series, legend } as Option;
  };
}

const PRICED_SCOPE = "Priced end points";
const ALL_ASSETS = "All assets";

/** C15: why the asset base moves: additions and revaluation up, depreciation and disposals down, closing as a line. */
function AssetRoll({ results, pick }: { results: Results; pick: VersionPick }) {
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const [scope, setScope] = useState(ALL_ASSETS);
  const isPriced = scope === PRICED_SCOPE;
  const table = isPriced ? results["allocated:asset_roll"] : results.asset_roll;
  const { data, error } = useBuilt(() => (table ? assetRollData(table, pick, isPriced ? priced : null) : null), [table, pick, isPriced, priced]);
  const baseClosing = pick.baseline ? `${CLOSING} (${pick.baseline})` : null;
  const ownAxis = data ? needsOwnAxis(data, [OPENING, CLOSING, ...(baseClosing ? [baseClosing] : [])]) : false;
  const decorate = useMemo(() => {
    const axis = ownAxis ? 1 : undefined;
    const at = axis === undefined ? {} : { yAxisIndex: axis };
    // Opening rides on the closing line's axis (hidden), so it never stretches the movements' axis.
    const lines = [{ name: OPENING, colour: INK, ...at }, { name: CLOSING, colour: INK, ...at }, ...(baseClosing ? [{ name: baseClosing, colour: INK, dashed: true, ...at }] : [])];
    return chain(...(ownAxis ? [twoAxes] : []), withLines(lines), withHidden([OPENING]));
  }, [ownAxis, baseClosing]);
  return (
    <ViewCard
      title="Asset base roll-forward"
      controls={<Pick label="Assets" value={scope} options={[ALL_ASSETS, PRICED_SCOPE]} onChange={setScope} />}
      data={data}
      error={error}
      type="stacked"
      unit={`$000 · ${pick.version} · ${isPriced ? "asset base allocated to priced end points" : "all assets"} · depreciation and disposals below zero${ownAxis ? " · closing on the right axis" : ""}${baseClosing ? " · dashed: baseline closing" : ""}`}
      decorate={decorate}
      fold={false}
      note="Opening + additions + revaluation - depreciation - disposals = closing in every year (opening is in the numbers and CSV)."
    />
  );
}

/** C16: closing asset base by class group, click to drill into asset classes, new capex optionally as its own class. */
function AssetClasses({ results, pick }: { results: Results; pick: VersionPick }) {
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const [scope, setScope] = useState(ALL_ASSETS);
  const [separate, setSeparate] = useState(false);
  const [path, setPath] = useState<string[]>([]);
  const isPriced = scope === PRICED_SCOPE;
  const raw = isPriced ? results["allocated:asset_roll"] : results.asset_roll;
  const table = useMemo(() => (raw ? assetClassTable(raw, separate) : undefined), [raw, separate]);
  const spec = useMemo(() => assetClassSpec(pick, isPriced ? priced : null, path), [pick, isPriced, priced, path]);
  const { data, error } = useAggregate(table, spec);
  const state = useMemo(() => {
    try {
      return table ? drillState(table, spec) : null;
    } catch {
      return null;
    }
  }, [table, spec]);
  const depth = state?.levels ? state.levels.indexOf(state.seriesColumn!) : 0;
  const onPick = state && !state.atBottom && data ? (name: string) => {
    const s = data.series.find((x) => x.name === name);
    setPath([...path.slice(0, depth), s?.group ?? name]);
  } : undefined;
  return (
    <ViewCard
      title="Asset base by class"
      controls={
        <>
          <Pick label="Assets" value={scope} options={[ALL_ASSETS, PRICED_SCOPE]} onChange={(v) => { setScope(v); setPath([]); }} />
          <label>
            <input type="checkbox" checked={separate} onChange={(e) => { setSeparate(e.target.checked); setPath([]); }} /> {NEW_CAPEX} as its own class
          </label>
          <span className="crumbs">
            <button className="link" onClick={() => setPath([])}>All class groups</button>
            {path.map((m, i) => (
              <span key={i}> › <button className="link" onClick={() => setPath(path.slice(0, i + 1))}>{m}</button></span>
            ))}
            <span className="hint">{state?.atBottom ? " · lowest level" : " · click a bar to drill down"}</span>
          </span>
        </>
      }
      data={data}
      error={error}
      type="stacked"
      unit={`$000 closing value · ${isPriced ? "allocated to priced end points" : "all assets"}${separate ? ` · ${NEW_CAPEX}: everything from the capital plan` : ""}`}
      onPick={onPick}
    />
  );
}

// ---------------------------------------------------------------- Allocation

/** Greys for end points no charge recovers, so the priced share stands out (C17). */
const UNPRICED_GREYS = ["#b4b2a9", "#d3d1c7", "#8f8d86", "#e4e2da"];
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * C17 drawing: horizontal 100% bars, priced end points in the series colours and the others in grey, the share axis
 * in percent, and a tooltip listing the routes from the pool to the end point.
 */
function poolSplitDecorate(priced: string[], routes: Map<string, { route: string; share: string }[]>): Decorate {
  return (option, data) => {
    const flipped = horizontal(option, data);
    const pricedNames = data.series.map((s) => s.name).filter((n) => priced.includes(n));
    const greyNames = data.series.map((s) => s.name).filter((n) => !priced.includes(n));
    const colourOf = (n: string) => (priced.includes(n) ? SERIES_COLOURS[pricedNames.indexOf(n) % SERIES_COLOURS.length]! : UNPRICED_GREYS[greyNames.indexOf(n) % UNPRICED_GREYS.length]!);
    const series = seriesList(flipped).map((s) => ({ ...s, barMaxWidth: 28, itemStyle: { ...(s.itemStyle as object), color: colourOf(String(s.name)), opacity: 1 } }));
    const tooltip = {
      trigger: "item",
      formatter: (p: { name?: string; seriesName?: string; value?: unknown }) => {
        const pool = p.name ?? "", end = p.seriesName ?? "";
        const list = routes.get(JSON.stringify([pool, end])) ?? [];
        const lines = list.length > 1 || (list[0] && list[0].route.split(" > ").length > 2) ? list.map((r) => `${escapeHtml(r.route)}: ${percent(Number(r.share))}`) : [];
        return [`<b>${escapeHtml(pool)} → ${escapeHtml(end)}</b>: ${percent(Number(p.value ?? 0))}`, ...lines].join("<br/>");
      },
    };
    return { ...flipped, series, tooltip, xAxis: { ...(flipped.xAxis as object), max: 1, axisLabel: { formatter: percent } } } as Option;
  };
}

/** One year picker shared by the allocation views that show a single year. */
function YearPick(props: { years: string[]; value: string; onChange: (v: string) => void }) {
  return <Pick label="Year" value={props.value} options={props.years} onChange={props.onChange} />;
}

/** C17: for one year, how each pool splits between end points; non-priced end points in grey. */
function PoolSplit({ results, pick, fy, years, setFy }: AllocationProps) {
  const table = results.allocation;
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const spec = useMemo(() => poolSplitSpec(pick.version, fy), [pick.version, fy]);
  const { data, error } = useAggregate(table, spec);
  const decorate = useMemo(() => poolSplitDecorate(priced, table ? poolRoutes(table, pick.version, fy) : new Map()), [priced, table, pick.version, fy]);
  return (
    <ViewCard
      title="Where each pool sends its costs"
      controls={<YearPick years={years} value={fy} onChange={setFy} />}
      data={data}
      error={error}
      type="stacked"
      unit={`share of each pool · ${pick.version} · ${fy} · grey: end points no charge recovers`}
      decorate={decorate}
      fold={false}
      x="Pool"
      height={Math.max(300, 120 + 36 * (data?.categories.length ?? 0))}
      note="Every pool's bar adds to 100%. Hover a segment for the route(s) the cost takes. Pools are every node that passes cost on, including intermediate ones."
    />
  );
}

/** C18: priced share of each pool over time (or the share to one chosen end point). */
function PoolPricedShare({ results, pick }: AllocationProps) {
  const table = results.allocation;
  const priced = useMemo(() => pricedEndPoints(results.prices), [results.prices]);
  const ends = table ? distinctValues(table, "End point") : [];
  const [end, setEnd] = useState(ALL_PRICED);
  const chosen = end !== ALL_PRICED && ends.includes(end) ? end : ALL_PRICED;
  const spec = useMemo(() => pricedSharePoolSpec(pick, chosen === ALL_PRICED ? priced : [chosen]), [pick, chosen, priced]);
  const { data, error } = useAggregate(table, spec);
  return (
    <ViewCard
      title={chosen === ALL_PRICED ? "Priced share by pool" : `Share to ${chosen} by pool`}
      controls={<Pick label="Share to" value={chosen} options={ends} onChange={setEnd} none={`Priced end points (${priced.length})`} />}
      data={data}
      error={error}
      type="line"
      unit={`% of each pool · ${chosen === ALL_PRICED ? "to end points a charge recovers" : `to ${chosen}`}`}
      decorate={asPercent}
      note="A pool with no share to these end points in any year shown has no line."
    />
  );
}

/** C19: for one year, the opex and closing asset value that flow through each pool. */
function PoolCarries({ results, pick, fy, years, setFy }: AllocationProps) {
  const opex = results["allocated:opex"];
  const assets = results["allocated:asset_roll"];
  const { data, error } = useBuilt(() => (opex || assets ? poolCarriesData(opex, assets, pick.version, fy) : null), [opex, assets, pick.version, fy]);
  return (
    <ViewCard
      title="How much each pool carries"
      controls={<YearPick years={years} value={fy} onChange={setFy} />}
      data={data}
      error={error}
      type="bar"
      unit={`$000 · ${pick.version} · ${fy} · ${POOL_OPEX.toLowerCase()} and ${POOL_ASSETS.toLowerCase()} booked to each pool`}
      decorate={horizontal}
      fold={false}
      x="Pool"
      height={Math.max(300, 120 + 48 * (data?.categories.length ?? 0))}
      note="Sorted by opex plus asset value. A pool with no allocator rows keeps its own cost (Southlake: Commercial)."
    />
  );
}

interface AllocationProps {
  results: Results;
  pick: VersionPick;
  fy: string;
  years: string[];
  setFy: (fy: string) => void;
}

/** The allocation views, sharing one year between the two that show a single year. */
function AllocationViews({ results, pick }: { results: Results; pick: VersionPick }) {
  const years = useMemo(() => (results.allocation ? distinctValues(results.allocation, "FY") : []), [results.allocation]);
  const [year, setYear] = useState("");
  const fy = years.includes(year) ? year : (years[0] ?? "");
  const props = { results, pick, fy, years, setFy: setYear };
  return (
    <>
      <PoolSplit {...props} />
      <PoolPricedShare {...props} />
      <PoolCarries {...props} />
    </>
  );
}

// ---------------------------------------------------------------- Change from baseline

/** C08: traffic of the chosen version less the baseline, by year and market (or another split), negatives filled. */
function TrafficChange({ results, pick }: { results: Results; pick: VersionPick }) {
  const table = results["input:traffic"];
  const facts = table ? table.columns.filter((c) => c.role === "fact").map((c) => c.name) : [];
  const splits = table ? table.columns.filter((c) => c.role === "dimension" && c.name !== "Version" && c.name !== "FY").map((c) => c.name) : [];
  const [measure, setMeasure] = useState("Passengers");
  const [split, setSplit] = useState("Market");
  const m = facts.includes(measure) ? measure : (facts[0] ?? measure);
  const by = splits.includes(split) ? split : "";
  const spec = useMemo(() => changeSpec(pick, "input:traffic", m, by || null), [pick, m, by]);
  const built = useBuilt(() => (table && spec ? aggregate(table, spec) : null), [table, spec]);
  return (
    <ViewCard
      title={`Change in ${m.toLowerCase()} from baseline`}
      controls={
        <>
          <Pick label="Measure" value={m} options={facts} onChange={setMeasure} />
          <Pick label="Split by" value={by} options={splits} onChange={setSplit} none="Nothing (total)" />
        </>
      }
      data={built.data}
      error={built.error}
      type="bar"
      unit={pick.baseline ? `${unitOf(table, m) ?? m} · ${pick.version} less ${pick.baseline} · below zero: lower than the baseline` : undefined}
      note={pick.baseline ? "Any chart on a results tab can show this too: Show > Change from <version>." : "Choose a baseline at the top to see the change from it."}
    />
  );
}

// ---------------------------------------------------------------- The tab

export function ViewsTab({ results, runMixes, versioned = [] }: { results: Results; runMixes?: RunMixes; versioned?: string[] }) {
  const versions = useMemo(() => {
    const t = results.prices ?? results.building_blocks ?? results["input:opex"];
    return t ? distinctValues(t, "Version") : [];
  }, [results]);
  const [version, setVersion] = useState("Base");
  const [baseline, setBaseline] = useState("");
  const v = versions.includes(version) ? version : (versions[0] ?? version);
  const pick = useMemo<VersionPick>(() => ({ version: v, baseline: baseline && baseline !== v ? baseline : null }), [v, baseline]);

  return (
    <div className="views">
      <section className="panel">
        <div className="controls">
          <Pick label="Version" value={v} options={versions} onChange={setVersion} />
          <Pick label="Compare with (baseline)" value={baseline} options={versions.filter((x) => x !== v)} onChange={setBaseline} none="No baseline" />
        </div>
        <p className="hint">The chosen version is solid; the baseline is dashed (lines) or faded (bars). Versions are compared, never added.</p>
      </section>
      <h2>Prices</h2>
      <PricePath results={results} pick={pick} />
      <AveragePrice results={results} pick={pick} />
      <PriceBridge results={results} pick={pick} runMixes={runMixes} versioned={versioned} />
      <CapexPax results={results} pick={pick} runMixes={runMixes} versioned={versioned} />
      <h2>Volumes</h2>
      <TrafficChange results={results} pick={pick} />
      <h2>Required revenue</h2>
      <RequiredRevenue results={results} pick={pick} />
      <h2>Opex</h2>
      <OpexByDivision results={results} pick={pick} />
      <OpexShare results={results} pick={pick} />
      <OpexPerPassenger results={results} pick={pick} />
      <h2>Capex</h2>
      <CapexByProject results={results} pick={pick} />
      <LargestProjects results={results} pick={pick} />
      <CapexMoved results={results} pick={pick} />
      <h2>Assets</h2>
      <AssetRoll results={results} pick={pick} />
      <AssetClasses results={results} pick={pick} />
      <h2>Allocation</h2>
      <AllocationViews results={results} pick={pick} />
    </div>
  );
}
