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

function foldOther(data: ChartData): ChartData {
  if (data.series.length <= MAX_SERIES) return data;
  const keep = data.series.slice(0, MAX_SERIES - 1);
  const rest = data.series.slice(MAX_SERIES - 1);
  const other = data.categories.map((_, i) => {
    const vals = rest.map((s) => s.values[i]).filter((v): v is string => v !== null);
    return vals.length ? String(vals.reduce((t, v) => t + Number(v), 0)) : null;
  });
  return { ...data, series: [...keep, { name: `Other (${rest.length})`, values: other }] };
}

export function Chart(props: {
  data: ChartData;
  type: "bar" | "stacked" | "line" | "area";
  title: string;
  unit?: string | undefined;
  onPick?: ((series: string) => void) | undefined;
  height?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const pick = useRef(props.onPick);
  pick.current = props.onPick;

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: "canvas" });
    chart.current = c;
    c.on("click", (p) => {
      if (p.seriesName) pick.current?.(p.seriesName);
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
    const data = foldOther(props.data);
    const single = data.series.length === 1;
    const stacked = props.type === "stacked" || props.type === "area";
    const isLine = props.type === "line" || props.type === "area";
    c.setOption(
      {
        textStyle: { fontFamily: "Arial, Helvetica, sans-serif", color: "#3d3d3a" },
        color: SERIES_COLOURS,
        animation: false,
        title: { text: props.title, left: 0, top: 0, textStyle: { fontSize: 15, fontWeight: 600, color: "#1f1f1e" }, subtext: props.unit ?? "", subtextStyle: { color: "#73726c" } },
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
        series: data.series.map((s) => ({
          name: s.name,
          type: isLine ? "line" : "bar",
          stack: stacked ? "total" : undefined,
          areaStyle: props.type === "area" ? { opacity: 0.85 } : undefined,
          data: s.values.map((v) => (v === null ? null : Number(v))),
          barMaxWidth: 36,
          itemStyle: isLine ? undefined : { borderRadius: stacked ? 0 : [4, 4, 0, 0], borderColor: "#ffffff", borderWidth: stacked ? 1 : 0 },
          lineStyle: { width: 2 },
          symbolSize: 8,
          showSymbol: isLine && data.categories.length <= 24,
          emphasis: { focus: "series" },
          cursor: pick.current ? "pointer" : "default",
        })),
      },
      { notMerge: true },
    );
  }, [props.data, props.type, props.title, props.unit]);

  return <div ref={el} className="chart" style={{ height: props.height ?? 420 }} />;
}
