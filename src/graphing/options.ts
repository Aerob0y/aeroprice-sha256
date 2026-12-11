/**
 * Chart options (catalogue C25, GRA-OPT-001 to GRA-OPT-006): narrow a chart to the series, versions and years the
 * reader wants, show it as an index or in today's dollars, and compare two copies side by side. Index and today's
 * dollars are display transforms of the chart's own sums; the CPI index itself comes from the calculation node
 * `cpi_index`, never from here. Pure: the same chart data and options always give the same result.
 */
import Decimal from "decimal.js";
import { ChartSpec, type ChartData, type ChartView } from "../contracts/chart.js";
import type { Table } from "../contracts/table.js";
import { naturalSort } from "./aggregate.js";

/** At most this many series (or versions) ticked at once (GRA-OPT-001). */
export const MAX_PICK = 7;
/** The result and column that hold the CPI index (CALC-CPI): 1 in the first model year. */
export const CPI_NODE = "cpi_index";
export const CPI_COLUMN = "CPI index";

const groupOf = (s: ChartData["series"][number]) => s.group ?? s.name;

/** Every series value in the chart data (one per series, whatever the versions), in the order drawn. */
export function seriesGroups(data: ChartData): string[] {
  return [...new Set(data.series.map(groupOf))];
}

/**
 * Tick or untick one name in a picker of `all` names (GRA-OPT-001). `picked` null means all are shown. At least one
 * stays ticked and at most seven: a click that would break either leaves the pick as it is. When more than seven
 * names exist and none are picked yet, the first click starts a pick holding only that name. Returns null when every
 * name ends up ticked, in `all` order otherwise.
 */
export function toggleSeries(picked: readonly string[] | null | undefined, all: readonly string[], name: string): string[] | null {
  const present = picked?.filter((p) => all.includes(p)) ?? [];
  const cur = present.length ? present : all.length <= MAX_PICK ? [...all] : [];
  let next: string[];
  if (cur.includes(name)) next = cur.length === 1 ? cur : cur.filter((n) => n !== name);
  else next = cur.length >= MAX_PICK ? cur : [...cur, name];
  const ordered = all.filter((n) => next.includes(n));
  return ordered.length === all.length ? null : ordered;
}

/** The pick that applies to these names: the picked names that exist, or null (all) when none do. */
export function pickedSeries(picked: readonly string[] | null | undefined, all: readonly string[]): string[] | null {
  const present = all.filter((n) => picked?.includes(n));
  return present.length ? present.slice(0, MAX_PICK) : null;
}

/** Money units: dollars ("$000", "$ per passenger") or a currency code ("NZD000"); first-year dollars are already real. */
export function isMoney(unit: string | null | undefined): boolean {
  if (!unit || /^first-year/i.test(unit)) return false;
  return unit.includes("$") || /^[A-Z]{3}(\d+|k|m)?$/.test(unit);
}

/** The years shown: from and to (in either order), both included. */
export function inYears(c: string, years: { from: string; to: string }): boolean {
  const [lo, hi] = naturalSort(years.from, years.to) <= 0 ? [years.from, years.to] : [years.to, years.from];
  return naturalSort(c, lo) >= 0 && naturalSort(c, hi) <= 0;
}

export interface Shown {
  data: ChartData;
  /** The unit after the options, e.g. "$000 in FY2027 dollars" or "index (FY2027 = 100)". */
  unit: string | undefined;
  /** Why something was left out or left as it is. */
  notes: string[];
}

/**
 * Apply a chart's options to its chart data, in this order: the series pick, today's dollars (rebased so the first
 * year shown = 1), index from a year, then the year range. `version` is the version of series that carry none.
 */
export function applyView(data: ChartData, view: ChartView | null | undefined, ctx: { x: string; unit?: string | undefined; cpi?: Table | null | undefined; version: string }): Shown {
  const notes: string[] = [];
  let unit = ctx.unit;
  if (!view) return { data, unit, notes };
  const years = ctx.x === "FY" ? data.categories : [];
  const range = view.years && years.length ? view.years : null;
  const shownCats = range ? data.categories.filter((c) => inYears(c, range)) : data.categories;
  // Series pick first, so notes speak only of series that are ticked.
  const pick = pickedSeries(view.series, seriesGroups(data));
  let series = pick ? data.series.filter((s) => pick.includes(groupOf(s))) : data.series;

  if (view.real) {
    if (!years.length) notes.push("Today's dollars needs financial years along the x axis; values left as they are.");
    else if (!isMoney(unit)) notes.push(`Today's dollars applies to money only; ${unit ?? "these values"} left as they are.`);
    else if (!ctx.cpi) notes.push("No CPI index in the results; values left as they are.");
    else {
      const idx = new Map<string, string>();
      for (const r of ctx.cpi.rows) if (r[CPI_COLUMN] !== null && r[CPI_COLUMN] !== undefined) idx.set(`${String(r.Version)}|${String(r.FY)}`, String(r[CPI_COLUMN]));
      const first = shownCats[0] ?? data.categories[0]!;
      const missing = new Set<string>();
      series = series.map((s) => {
        const version = s.version ?? ctx.version;
        const base = idx.get(`${version}|${first}`);
        return {
          ...s,
          values: s.values.map((v, i) => {
            if (v === null) return null;
            const at = idx.get(`${version}|${data.categories[i]!}`);
            if (!base || !at || new Decimal(at).isZero()) return void missing.add(`${version} ${data.categories[i]!}`), null;
            return new Decimal(v).times(base).div(at).toString();
          }),
        };
      });
      if (missing.size) notes.push(`No CPI index for ${[...missing].sort(naturalSort).join(", ")}; left empty.`);
      unit = `${unit} in ${first} dollars`;
    }
  }

  if (view.indexFrom) {
    const at = data.categories.indexOf(view.indexFrom);
    series = series.filter((s) => {
      const v = at < 0 ? null : s.values[at];
      const ok = v !== null && v !== undefined && !new Decimal(v).isZero();
      if (!ok) notes.push(`${s.name} has no value in ${view.indexFrom}, so it is left out of the index.`);
      return ok;
    });
    series = series.map((s) => {
      const base = new Decimal(s.values[at]!);
      return { ...s, values: s.values.map((v) => (v === null ? null : new Decimal(v).div(base).times(100).toString())) };
    });
    unit = `index (${view.indexFrom} = 100)`;
  }

  if (range) {
    const keep = data.categories.map((c) => inYears(c, range));
    series = series.map((s) => ({ ...s, values: s.values.filter((_, i) => keep[i]) }));
  }
  // Undated values ("All years") follow their series; they are left out once values are rebased or indexed.
  const allYears = data.allYears && !view.real && !view.indexFrom
    ? series.map((s) => data.allYears![data.series.findIndex((x) => x.name === s.name)] ?? null)
    : undefined;
  const { allYears: _drop, ...rest } = data;
  return { data: { ...rest, categories: shownCats, series, ...(allYears ? { allYears } : {}) }, unit, notes };
}

/** The view of the first chart, or of the second ("beside") one, of a spec. */
export function viewOf(spec: ChartSpec, which: "main" | "beside"): ChartView {
  const o = spec.options ?? {};
  if (which === "beside") return o.beside?.view ?? {};
  const { beside: _b, ...view } = o;
  return view;
}

/** The spec of the second chart: the same chart with its own versions and view. Null when Compare is off. */
export function besideSpec(spec: ChartSpec): ChartSpec | null {
  const b = spec.options?.beside;
  if (!b) return null;
  const filters = { ...spec.filters };
  if (b.versions) filters.Version = b.versions;
  return { ...spec, id: `${spec.id}:beside`, filters, options: b.view };
}

/** Change one chart's view. With "Link years" on, a change of years is made to both charts (GRA-OPT-005). */
export function updateView(spec: ChartSpec, which: "main" | "beside", patch: Partial<ChartView>): ChartSpec {
  const o = spec.options ?? {};
  const linked = o.beside?.linkYears && "years" in patch;
  const main = which === "main" || linked ? { ...viewOf(spec, "main"), ...(which === "main" ? patch : { years: patch.years }) } : viewOf(spec, "main");
  const beside = o.beside
    ? { ...o.beside, view: which === "beside" || linked ? { ...o.beside.view, ...(which === "beside" ? patch : { years: patch.years }) } : o.beside.view }
    : o.beside;
  return { ...spec, options: { ...main, ...(beside !== undefined ? { beside } : {}) } };
}

/** Turn Compare on (a copy of the first chart's view, same versions, years linked) or off. */
export function setBeside(spec: ChartSpec, on: boolean): ChartSpec {
  const main = viewOf(spec, "main");
  return { ...spec, options: { ...main, beside: on ? { view: { ...main }, versions: null, linkYears: true } : null } };
}

/** Turn "Link years" on or off; turning it on gives the second chart the first chart's years. */
export function setLinkYears(spec: ChartSpec, on: boolean): ChartSpec {
  const b = spec.options?.beside;
  if (!b) return spec;
  const view = on ? { ...b.view, years: viewOf(spec, "main").years ?? null } : b.view;
  return { ...spec, options: { ...spec.options, beside: { ...b, view, linkYears: on } } };
}

/** The panel's summary line: "Chart options: Base, Board · FY2027-FY2035", then any pick, index or today's dollars. */
export function optionsSummary(view: ChartView, versions: readonly string[], categories: readonly string[], isYears: boolean): string {
  const parts: string[] = [];
  if (versions.length) parts.push(versions.join(", "));
  const range = view.years ?? (isYears && categories.length ? { from: categories[0]!, to: categories[categories.length - 1]! } : null);
  if (range && isYears) parts.push(range.from === range.to ? range.from : `${range.from}-${range.to}`);
  if (view.series?.length) parts.push(view.series.length === 1 ? view.series[0]! : `${view.series[0]} and ${view.series.length - 1} more`);
  if (view.indexFrom) parts.push(`index ${view.indexFrom} = 100`);
  if (view.real) parts.push("today's dollars");
  return `Chart options${parts.length ? `: ${parts.join(" · ")}` : ""}`;
}

/** The page address (hash) for a tab and the chart shown on it (GRA-OPT-003): "#tab=...&chart=<spec as JSON>". */
export function toAddress(tab: string, spec: ChartSpec | null): string {
  const p = new URLSearchParams({ tab });
  if (spec) p.set("chart", JSON.stringify(spec));
  return `#${p.toString()}`;
}

/** Read a page address back: the tab, and the chart spec when it is a valid one (anything else is ignored). */
export function fromAddress(hash: string): { tab: string | null; spec: ChartSpec | null } {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const text = p.get("chart");
  let spec: ChartSpec | null = null;
  if (text) {
    try {
      const parsed = ChartSpec.safeParse(JSON.parse(text));
      if (parsed.success) spec = parsed.data;
    } catch {
      spec = null;
    }
  }
  return { tab: p.get("tab"), spec };
}
