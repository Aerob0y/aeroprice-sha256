/**
 * Draws chart data with ECharts: zoom (wheel, drag, slider), hover tooltip, legend
 * toggles; images are saved with the Download image form (imageExport.ts). Clicking a bar or point calls onPick with its series name,
 * which the explorer uses to drill down. Styling: Arial, no gridlines, legend
 * below the plot so it never overlaps the data.
 */
import * as echarts from "echarts";
import { useEffect, useRef } from "react";
import type { ChartData } from "../../contracts/chart.js";
import { totals } from "../../graphing/totals.js";
import { axisScale, type AxisScale } from "../../graphing/units.js";

/** Categorical colours in fixed order (validated palette, light mode). A 9th series folds into "Other". */
export const SERIES_COLOURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const MAX_SERIES = 8;
/** The class groups keep the same colour in every chart (GRA-007), taken from the palette above. */
export const FIXED_COLOURS: Record<string, string> = {
  Terminal: "#257de0",
  Commercial: "#f47230",
  Landside: "#f2a600",
  Corporate: "#ee7fac",
  Airfield: "#008a17",
  Utilities: "#6a4ce2",
};
/** "Other" is a neutral grey, so it never looks like one of the named series. */
export const OTHER_COLOUR = "#9c9a92";
const isOther = (group: string) => /^Other \(\d+\)$/.test(group);

/**
 * A colour for each group. Class groups take their fixed colours. The rest take the remaining colours in the order
 * of every value the series could take before filters (the domain), so a series keeps its colour when a filter removes
 * others; when the domain has more values than colours, they go in the order shown instead.
 */
export function groupColours(shown: string[], domain: string[] = shown): Map<string, string> {
  const named = shown.filter((g) => !isOther(g));
  const fullDomain = named.every((g) => domain.includes(g)) ? domain : named;
  const used = new Set(fullDomain.filter((g) => FIXED_COLOURS[g]).map((g) => FIXED_COLOURS[g]!));
  const free = SERIES_COLOURS.filter((c) => !used.has(c));
  const restDomain = fullDomain.filter((g) => !FIXED_COLOURS[g]);
  const order = restDomain.length <= free.length ? restDomain : named.filter((g) => !FIXED_COLOURS[g]);
  const palette = free.length ? free : SERIES_COLOURS;
  return new Map(shown.map((g) => [g, isOther(g) ? OTHER_COLOUR : (FIXED_COLOURS[g] ?? palette[order.indexOf(g) % palette.length]!)]));
}

/** The colour group of a series: its own name, or the series value shared by every version of it. */
const groupOf = (s: ChartData["series"][number]) => s.group ?? s.name;

/** Keeps the first 7 groups and folds the rest into "Other", separately for each version (versions are never added). */
export function foldOther(data: ChartData): ChartData {
  const groups = [...new Set(data.series.map(groupOf))];
  if (groups.length <= MAX_SERIES) return data;
  const keepGroups = new Set(groups.slice(0, MAX_SERIES - 1));
  const keep = data.series.filter((s) => keepGroups.has(groupOf(s)));
  const rest = data.series.filter((s) => !keepGroups.has(groupOf(s)));
  const name = `Other (${groups.length - keepGroups.size})`;
  const versions = [...new Set(rest.map((s) => s.version))];
  const others = versions.map((version) => {
    const part = rest.filter((s) => s.version === version);
    const values = data.categories.map((_, i) => {
      const vals = part.map((s) => s.values[i]).filter((v): v is string => v !== null && v !== undefined);
      return vals.length ? String(vals.reduce((t, v) => t + Number(v), 0)) : null;
    });
    return version === undefined ? { name, values } : { name: data.seriesColumn ? `${name} (${version})` : version, values, group: name, version };
  });
  return { ...data, series: [...keep, ...others] };
}

/** Dash patterns for versions other than the chosen one, in order (GRA-005: chosen solid, others dashed). */
const DASHES: (number[] | "solid")[] = [[8, 4], [2, 3], [10, 3, 2, 3], [4, 4]];
const BASELINE_DASH = [6, 4];

/**
 * Colour, dash and stack for each series. Every version of a series shares its colour; the chosen version is solid
 * and the others are dashed (lines) or faded (bars); each version stacks on its own, so versions are never added.
 * The baseline version is a thinner dashed line in the series' colour, left out of the legend (GRA-008).
 */
export function seriesStyles(data: ChartData, type: "bar" | "stacked" | "line" | "area") {
  const groups = [...new Set(data.series.map(groupOf))];
  const colours = groupColours(groups, data.domain?.groups);
  const baseline = data.versions?.baseline;
  const others = (data.versions?.list ?? []).filter((v) => v !== data.versions?.primary && v !== baseline);
  const versionOrder = data.domain?.versions.length ? data.domain.versions : (data.versions?.list ?? []);
  return data.series.map((s) => {
    // Bars cannot be dashed: a single total split only by version takes one colour per version instead.
    const byVersionColour = groups.length === 1 && s.version !== undefined && (type === "bar" || type === "stacked");
    const colour = byVersionColour ? SERIES_COLOURS[versionOrder.indexOf(s.version!) % SERIES_COLOURS.length]! : colours.get(groupOf(s))!;
    const isBaseline = baseline !== undefined && s.version === baseline;
    const secondary = s.version !== undefined && s.version !== data.versions?.primary && !isBaseline;
    const dash = isBaseline ? BASELINE_DASH : secondary ? DASHES[others.indexOf(s.version!) % DASHES.length]! : ("solid" as const);
    return { colour, secondary, baseline: isBaseline, dash, stack: `total:${s.version ?? ""}` };
  });
}

type ChartType = "bar" | "stacked" | "line" | "area";

/**
 * The axis scale for chart data, chosen from the largest value the axis must reach (the largest stack when the chart
 * stacks) and the smallest non-zero value (so no rate shows as 0.0%).
 */
export function chartScale(data: ChartData, type: ChartType, unit: string | null | undefined): AxisScale {
  const stacked = type === "stacked" || type === "area";
  const styles = seriesStyles(data, type);
  let largest = 0;
  let smallest = 0;
  const stacks = new Map<string, { pos: number; neg: number }>();
  data.series.forEach((s, i) => {
    s.values.forEach((v, c) => {
      if (v === null) return;
      const n = Number(v);
      if (n !== 0 && (smallest === 0 || Math.abs(n) < smallest)) smallest = Math.abs(n);
      if (!stacked) return void (largest = Math.max(largest, Math.abs(n)));
      const key = `${styles[i]!.stack}|${c}`;
      const t = stacks.get(key) ?? { pos: 0, neg: 0 };
      if (n > 0) t.pos += n;
      else t.neg -= n;
      stacks.set(key, t);
    });
  });
  for (const t of stacks.values()) largest = Math.max(largest, t.pos, t.neg);
  return axisScale(unit, largest, smallest);
}

/** A value in an axis scale, with thousands separators; a rate or share reads as a percentage ("28.0%"). */
export function scaled(v: number, scale: AxisScale): string {
  if (scale.label === "%") return `${(v * scale.factor).toLocaleString("en-NZ", { minimumFractionDigits: scale.decimals, maximumFractionDigits: scale.decimals })}%`;
  return (v * scale.factor).toLocaleString("en-NZ", { maximumFractionDigits: scale.decimals });
}

/** A value with its unit, for tooltips: "$12.3m"-style scales keep the label after the number; % is already in it. */
export function withUnit(v: number, scale: AxisScale): string {
  return scale.label === "%" ? scaled(v, scale) : `${scaled(v, scale)} ${scale.label}`.trim();
}

/** The ECharts option for chart data (already folded). Pure, so the house rules can be tested without a browser. */
export function chartOption(data: ChartData, type: ChartType, title: string, unit: string | undefined, pickable: boolean, context: string[] = []) {
  const styles = seriesStyles(data, type);
  const single = data.series.length === 1;
  const stacked = type === "stacked" || type === "area";
  const isLine = type === "line" || type === "area";
  const baseline = data.versions?.baseline;
  const scale = chartScale(data, type, unit ?? data.unit);
  const versionNote = data.versions && data.versions.list.length > (baseline ? 2 : 1) ? `Solid: ${data.versions.primary}; dashed or faded: other versions` : "";
  return {
    textStyle: { fontFamily: "Arial, Helvetica, sans-serif", color: "#3d3d3a" },
    color: SERIES_COLOURS,
    animation: false,
    title: {
      text: title,
      left: 0,
      top: 0,
      textStyle: { fontSize: 15, fontWeight: 600, color: "#1f1f1e" },
      // What the chart shows (GRA-015): unit, then versions, drill path and filters, then how it is drawn.
      subtext: [scale.label, ...context, data.cumulative ? "cumulative" : "", versionNote, baseline ? `Dashed: baseline (${baseline})` : ""].filter(Boolean).join(" · "),
      subtextStyle: { color: "#73726c" },
    },
    legend: single
      ? { show: false }
      : {
          type: "scroll",
          bottom: 0,
          left: 0,
          icon: "roundRect",
          itemWidth: 12,
          itemHeight: 12,
          textStyle: { color: "#3d3d3a" },
          // The baseline is explained in the subtitle, not the legend.
          data: data.series.filter((_, i) => !styles[i]!.baseline).map((s) => s.name),
        },
    tooltip: {
      trigger: isLine ? "axis" : "item",
      axisPointer: { type: isLine ? "line" : "shadow" },
      valueFormatter: (v: unknown) => (v === null || v === undefined ? "–" : withUnit(Number(v), scale)),
    },
    toolbox: {
      right: 0,
      top: 0,
      feature: {
        dataZoom: { yAxisIndex: "none", title: { zoom: "Zoom", back: "Undo zoom" } },
        restore: { title: "Reset" },
      },
    },
    grid: { left: 8, right: 16, top: 56, bottom: single ? 48 : 80, containLabel: true },
    dataZoom: [{ type: "inside" }, { type: "slider", height: 16, bottom: single ? 8 : 36 }],
    xAxis: { type: "category", data: data.categories, axisTick: { show: false }, axisLine: { lineStyle: { color: "#c2c0b6" } }, splitLine: { show: false } },
    yAxis: {
      type: "value",
      splitLine: { show: false },
      axisLine: { show: true, lineStyle: { color: "#c2c0b6" } },
      // One unit per axis (named in the subtitle); counts in the millions stay compact.
      axisLabel: {
        formatter: (v: number) =>
          scale.factor === 1 && Math.abs(v) >= 1e6 ? v.toLocaleString("en-NZ", { notation: "compact" }) : scaled(v, scale),
      },
    },
    series: [...data.series.map((s, i) => {
      const { colour, secondary, baseline: isBaseline, dash, stack } = styles[i]!;
      const values = s.values.map((v) => (v === null ? null : Number(v)));
      if (isBaseline) {
        // The baseline is a thin dashed line in the series' colour, stacked on its own when the chart stacks.
        return {
          name: s.name,
          type: "line",
          stack: stacked ? stack : undefined,
          data: values,
          itemStyle: { color: colour },
          lineStyle: { color: colour, width: 1.5, type: dash },
          showSymbol: false,
          emphasis: { focus: "series" },
          cursor: pickable ? "pointer" : "default",
        };
      }
      return {
        name: s.name,
        type: isLine ? "line" : "bar",
        // One stack per version, so versions sit side by side and are never stacked on each other.
        stack: stacked ? stack : undefined,
        areaStyle: type === "area" ? { opacity: secondary ? 0.25 : 0.85 } : undefined,
        data: values,
        barMaxWidth: 36,
        // A negative bar keeps its series' own fill (GRA-006): no inverse colour, same colour either side of zero.
        itemStyle: isLine
          ? { color: colour }
          : { color: colour, opacity: secondary ? 0.45 : 1, borderRadius: stacked ? 0 : [4, 4, 0, 0], borderColor: "#ffffff", borderWidth: stacked ? 1 : 0 },
        lineStyle: { color: colour, width: data.versions ? (secondary ? 1.5 : 2.5) : 2, type: dash },
        symbolSize: 8,
        showSymbol: isLine && data.categories.length <= 24,
        emphasis: { focus: "series" },
        cursor: pickable ? "pointer" : "default",
      };
    }), ...(type === "stacked" ? totalLabels(data, styles, scale) : [])],
  };
}

/**
 * A total over each stacked bar (small, grey): an empty bar on top of each stack whose label is the stack's exact
 * total. Each version keeps its own stack and total; a baseline line has none.
 */
function totalLabels(data: ChartData, styles: ReturnType<typeof seriesStyles>, scale: AxisScale) {
  const bars = data.series.filter((_, i) => !styles[i]!.baseline);
  return totals({ ...data, series: bars }).byCategory.map(({ version, values }) => ({
    name: `Total${version === null ? "" : ` (${version})`}`,
    type: "bar",
    stack: `total:${version ?? ""}`,
    data: values.map(() => 0),
    silent: true,
    tooltip: { show: false },
    itemStyle: { color: "transparent" },
    label: {
      show: true,
      position: "top",
      color: "#73726c",
      fontSize: 10,
      formatter: (p: { dataIndex: number }) => (values[p.dataIndex] === null ? "" : scaled(Number(values[p.dataIndex]), scale)),
    },
  }));
}

/** What the Download image form reads from the chart on the page: its option and the zoom range shown. */
export interface ChartImageSource {
  option: () => ReturnType<typeof chartOption>;
  zoom: () => { start: number; end: number; from: string; to: string } | null;
}

export function Chart(props: {
  data: ChartData;
  type: "bar" | "stacked" | "line" | "area";
  title: string;
  unit?: string | undefined;
  onPick?: ((series: string) => void) | undefined;
  height?: number;
  /** Versions, drill path and filters in words, shown in the subtitle. */
  context?: string[] | undefined;
  /** Filled with a way to read the chart for the Download image form. */
  imageSource?: { current: ChartImageSource | null } | undefined;
  /** Fold series beyond the eighth into "Other" (default true). Views that colour their own series turn it off. */
  fold?: boolean;
  /** Last step before drawing: a view adds its own marks (period lines, overlay lines, hatching) to the option. */
  decorate?: ((option: echarts.EChartsOption, data: ChartData) => echarts.EChartsOption) | undefined;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const pick = useRef(props.onPick);
  const shown = useRef<ChartData | null>(null);
  pick.current = props.onPick;

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: "canvas" });
    chart.current = c;
    c.on("click", (p) => {
      const s = p.seriesIndex === undefined ? undefined : shown.current?.series[p.seriesIndex];
      if (s) pick.current?.(groupOf(s));
    });
    const resize = new ResizeObserver(() => c.resize());
    resize.observe(el.current);
    return () => {
      resize.disconnect();
      c.dispose();
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const data = props.fold === false ? props.data : foldOther(props.data);
    shown.current = data;
    const base = chartOption(data, props.type, props.title, props.unit, !!pick.current, props.context);
    // A view adds its own marks (period lines, overlay lines, hatching) as the last step.
    // The decorated option keeps the house-rule option's shape (decorators only add marks), so the image export can read it.
    const option = props.decorate ? (props.decorate(base as unknown as echarts.EChartsOption, data) as unknown as typeof base) : base;
    c.setOption(option, { notMerge: true });
    if (props.imageSource) {
      props.imageSource.current = {
        option: () => option,
        zoom: () => {
          const z = (c.getOption() as { dataZoom?: { start?: number; end?: number; startValue?: number; endValue?: number }[] }).dataZoom?.[0];
          const start = z?.start ?? 0, end = z?.end ?? 100;
          if (start <= 0 && end >= 100) return null;
          const last = data.categories.length - 1;
          const from = data.categories[Math.max(0, Math.min(last, z?.startValue ?? Math.round((start / 100) * last)))]!;
          const to = data.categories[Math.max(0, Math.min(last, z?.endValue ?? Math.round((end / 100) * last)))]!;
          return { start, end, from, to };
        },
      };
    }
  }, [props.data, props.type, props.title, props.unit, (props.context ?? []).join("\u0000"), props.fold, props.decorate]);

  return <div ref={el} className="chart" style={{ height: props.height ?? 420 }} />;
}
