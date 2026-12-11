/**
 * Download image (catalogue C26): the chart drawn again on a hidden copy at the chosen size, on white, with its
 * title, a subtitle built from the chart's state, the zoom range shown and a source line. The chart on the page does
 * not change. `imageOption` is pure so the layout rules can be tested without a browser.
 */
import * as echarts from "echarts";

export type ImageFormat = "png" | "svg";

/** Size presets, as on the CSV charts site. */
export const IMAGE_SIZES: { label: string; width: number; height: number }[] = [
  { label: "1600 × 900 (slides)", width: 1600, height: 900 },
  { label: "1200 × 750 (chart library)", width: 1200, height: 750 },
  { label: "800 × 600 (article 4:3)", width: 800, height: 600 },
  { label: "900 × 600 (article 3:2)", width: 900, height: 600 },
  { label: "1200 × 1200 (square)", width: 1200, height: 1200 },
  { label: "1200 × 627 (landscape post)", width: 1200, height: 627 },
];
export const MIN_SIZE = 100;
export const MAX_SIZE = 8000;

export interface ImageOptions {
  width: number;
  height: number;
  /** Hide the zoom slider and toolbar. */
  clean: boolean;
  /** "Source: aeroprice, <file>, engine <version>, <date>". */
  source: string;
  /** The categories shown when the chart is zoomed, first and last; null when the whole range is shown. */
  zoom: { start: number; end: number; from: string; to: string } | null;
}

/** Font scale for an image size: readable at 800 × 600, not small at 1600 × 900. */
export function fontScale(width: number, height: number): number {
  return Math.min(3, Math.max(0.9, Math.min(width / 1000, height / 600)));
}

/** Split text at " · " into lines no wider than `chars` characters (a part longer than that gets a line of its own). */
export function wrapParts(text: string, chars: number): string[] {
  const lines: string[] = [];
  for (const part of text.split(" · ").filter(Boolean)) {
    const last = lines.length ? lines[lines.length - 1]! : null;
    if (last !== null && last.length + 3 + part.length <= chars) lines[lines.length - 1] = `${last} · ${part}`;
    else lines.push(part);
  }
  return lines;
}

type Option = Record<string, any>;

/**
 * The option for the image: the chart's own option with fonts and margins scaled to the size, the subtitle wrapped
 * and extended with the zoom range, a white background, a source line at the bottom, and (Clean) no toolbar or slider.
 */
export function imageOption(base: Option, o: ImageOptions): Option {
  const k = fontScale(o.width, o.height);
  const px = (n: number) => Math.round(n * k);
  const margin = px(24);
  const sub = [base.title?.subtext ?? "", o.zoom ? `${o.zoom.from} to ${o.zoom.to}` : ""].filter(Boolean).join(" · ");
  const subSize = px(12);
  // Arial averages about 0.55 of the font size per character.
  const lines = wrapParts(sub, Math.max(20, Math.floor((o.width - 2 * margin) / (subSize * 0.55))));
  const titleSize = px(16);
  const top = margin + titleSize + px(8) + lines.length * Math.round(subSize * 1.35) + px(28);
  const sourceSize = px(10);
  const sourceSpace = sourceSize + px(12);
  const legendShown = base.legend?.show !== false;
  const sliderSpace = o.clean ? 0 : px(28);
  const legendSpace = legendShown ? px(28) : 0;
  const zoomInside = { type: "inside", ...(o.zoom ? { start: o.zoom.start, end: o.zoom.end } : {}) };
  const slider = { ...(base.dataZoom?.[1] ?? {}), type: "slider", height: px(16), bottom: margin + sourceSpace + legendSpace, ...(o.zoom ? { start: o.zoom.start, end: o.zoom.end } : {}) };
  const axis = (a: Option | undefined) => (a ? { ...a, axisLabel: { ...(a.axisLabel ?? {}), fontSize: px(12) } } : a);
  return {
    ...base,
    backgroundColor: "#ffffff",
    textStyle: { ...(base.textStyle ?? {}), fontSize: px(12) },
    title: {
      ...(base.title ?? {}),
      left: margin,
      top: margin,
      textStyle: { ...(base.title?.textStyle ?? {}), fontSize: titleSize },
      subtext: lines.join("\n"),
      subtextStyle: { ...(base.title?.subtextStyle ?? {}), fontSize: subSize, lineHeight: Math.round(subSize * 1.35) },
      itemGap: px(8),
    },
    legend: legendShown ? { ...base.legend, left: margin, bottom: margin + sourceSpace, itemWidth: px(12), itemHeight: px(12), textStyle: { ...(base.legend?.textStyle ?? {}), fontSize: px(12) } } : base.legend,
    toolbox: { show: false },
    grid: { ...(base.grid ?? {}), left: margin, right: margin, top, bottom: margin + sourceSpace + legendSpace + sliderSpace + px(8), containLabel: true },
    dataZoom: o.clean ? [zoomInside] : [zoomInside, slider],
    xAxis: axis(base.xAxis),
    yAxis: axis(base.yAxis),
    series: (base.series ?? []).map((s: Option) => (s.label ? { ...s, label: { ...s.label, fontSize: px(10) } } : s)),
    graphic: [{ type: "text", left: margin + px(5), bottom: Math.round(margin / 2), style: { text: o.source, fontSize: sourceSize, fill: "#73726c", fontFamily: "Arial, Helvetica, sans-serif" } }],
  };
}

/**
 * Draw the image on a hidden copy of the chart and return it: a PNG data URL, or SVG text. Pixel ratio is for PNG
 * only. Pass `ssr` to render without a page (tests).
 */
export function renderImage(base: Option, o: ImageOptions, format: ImageFormat, pixelRatio = 2, ssr = false): string {
  const host = ssr ? null : document.createElement("div");
  if (host) {
    host.style.cssText = `position:fixed;left:-${o.width + 100}px;top:0;width:${o.width}px;height:${o.height}px;`;
    document.body.appendChild(host);
  }
  const chart = echarts.init(host, undefined, { renderer: format === "svg" ? "svg" : "canvas", width: o.width, height: o.height, ...(ssr ? { ssr: true } : {}) });
  try {
    chart.setOption(imageOption(base, o));
    if (format === "svg") return chart.renderToSVGString();
    return chart.getDataURL({ type: "png", pixelRatio, backgroundColor: "#ffffff" });
  } finally {
    chart.dispose();
    host?.remove();
  }
}
