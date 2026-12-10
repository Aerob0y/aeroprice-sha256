/**
 * Draws chart data with ECharts: zoom (wheel, drag, slider), hover tooltip, legend
 * toggles, save as PNG. Clicking a bar or point calls onPick with its series name,
 * which the explorer uses to drill down. Styling: Arial, no gridlines, legend
 * below the plot so it never overlaps the data.
 */
import * as echarts from "echarts";
import { useEffect, useRef } from "react";
import type { ChartData } from "../../contracts/chart.js";

/** Categorical colours in fixed order (validated palette, light mode). A 9th series folds into "Other". */
export const SERIES_COLOURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const MAX_SERIES = 8;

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

/** Dash patterns for versions other than the chosen one, in order (GRC-00c / GRC-07a: chosen solid, others dashed). */
const DASHES: (number[] | "solid")[] = [[8, 4], [2, 3], [10, 3, 2, 3], [4, 4]];

/**
 * Colour, dash and stack for each series. Every version of a series shares its colour; the chosen version is solid
 * and the others are dashed (lines) or faded (bars); each version stacks on its own, so versions are never added.
 */
export function seriesStyles(data: ChartData, type: "bar" | "stacked" | "line" | "area") {
  const groups = [...new Set(data.series.map(groupOf))];
  const others = (data.versions?.list ?? []).filter((v) => v !== data.versions?.primary);
  return data.series.map((s) => {
    // Bars cannot be dashed: a single total split only by version takes one colour per version instead.
    const byVersionColour = groups.length === 1 && s.version !== undefined && (type === "bar" || type === "stacked");
    const index = byVersionColour ? data.versions!.list.indexOf(s.version!) : groups.indexOf(groupOf(s));
    const colour = SERIES_COLOURS[index % SERIES_COLOURS.length]!;
    const secondary = s.version !== undefined && s.version !== data.versions?.primary;
    const dash = secondary ? DASHES[others.indexOf(s.version!) % DASHES.length]! : ("solid" as const);
    return { colour, secondary, dash, stack: `total:${s.version ?? ""}` };
  });
}

export function Chart(props: {
  data: ChartData;
  type: "bar" | "stacked" | "line" | "area";
  title: string;
  unit?: string | undefined;
  onPick?: ((series: string) => void) | undefined;
  height?: number;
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
    const styles = seriesStyles(data, props.type);
    const single = data.series.length === 1;
    const stacked = props.type === "stacked" || props.type === "area";
    const isLine = props.type === "line" || props.type === "area";
    const option: echarts.EChartsOption =
      {
        textStyle: { fontFamily: "Arial, Helvetica, sans-serif", color: "#3d3d3a" },
        color: SERIES_COLOURS,
        animation: false,
        title: { text: props.title, left: 0, top: 0, textStyle: { fontSize: 15, fontWeight: 600, color: "#1f1f1e" }, subtext: [props.unit, data.versions ? `Solid: ${data.versions.primary}; dashed or faded: other versions` : ""].filter(Boolean).join(" · "), subtextStyle: { color: "#73726c" } },
        legend: single ? { show: false } : { type: "scroll", bottom: 0, left: 0, icon: "roundRect", itemWidth: 12, itemHeight: 12, textStyle: { color: "#3d3d3a" } },
        tooltip: {
          trigger: isLine ? "axis" : "item",
          axisPointer: { type: isLine ? "line" : "shadow" },
          valueFormatter: (v: unknown) => (v === null || v === undefined ? "–" : Number(v).toLocaleString("en-NZ", { maximumFractionDigits: 2 })),
        },
        toolbox: {
          right: 0,
          top: 0,
          feature: {
            dataZoom: { yAxisIndex: "none", title: { zoom: "Zoom", back: "Undo zoom" } },
            restore: { title: "Reset" },
            saveAsImage: { title: "Save PNG", pixelRatio: 2, name: props.title.replace(/[^\w -]+/g, "") },
          },
        },
        grid: { left: 8, right: 16, top: 56, bottom: single ? 48 : 80, containLabel: true },
        dataZoom: [{ type: "inside" }, { type: "slider", height: 16, bottom: single ? 8 : 36 }],
        xAxis: { type: "category", data: data.categories, axisTick: { show: false }, axisLine: { lineStyle: { color: "#c2c0b6" } }, splitLine: { show: false } },
        yAxis: {
          type: "value",
          splitLine: { show: false },
          axisLine: { show: true, lineStyle: { color: "#c2c0b6" } },
          axisLabel: { formatter: (v: number) => v.toLocaleString("en-NZ", { notation: Math.abs(v) >= 1e6 ? "compact" : "standard" }) },
        },
        series: data.series.map((s, i) => {
          const { colour, secondary, dash, stack } = styles[i]!;
          return {
            name: s.name,
            type: isLine ? "line" : "bar",
            // One stack per version, so versions sit side by side and are never stacked on each other.
            stack: stacked ? stack : undefined,
            areaStyle: props.type === "area" ? { opacity: secondary ? 0.25 : 0.85 } : undefined,
            data: s.values.map((v) => (v === null ? null : Number(v))),
            barMaxWidth: 36,
            itemStyle: isLine
              ? { color: colour }
              : { color: colour, opacity: secondary ? 0.45 : 1, borderRadius: stacked ? 0 : [4, 4, 0, 0], borderColor: "#ffffff", borderWidth: stacked ? 1 : 0 },
            lineStyle: { color: colour, width: data.versions ? (secondary ? 1.5 : 2.5) : 2, type: dash },
            symbolSize: 8,
            showSymbol: isLine && data.categories.length <= 24,
            emphasis: { focus: "series" },
            cursor: pick.current ? "pointer" : "default",
          };
        }),
      } as echarts.EChartsOption;
    c.setOption(props.decorate ? props.decorate(option, data) : option, { notMerge: true });
  }, [props.data, props.type, props.title, props.unit, props.fold, props.decorate]);

  return <div ref={el} className="chart" style={{ height: props.height ?? 420 }} />;
}
