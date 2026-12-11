/**
 * Contract: ChartSpec. Everything needed to draw a chart from a result table.
 * Saved in the model file, so a chart comes back exactly as it was.
 */
import { z } from "zod";

/** Display options for one chart (C25). Each is left out when off, so a chart without options is drawn as before. */
export const ChartView = z.object({
  /** The series (series values, not version names) ticked in the series picker; left out = all. 1 to 7 names. */
  series: z.array(z.string()).nullable().optional(),
  /** Financial years shown, from and to, both included (x axis FY only). */
  years: z.object({ from: z.string(), to: z.string() }).nullable().optional(),
  /** "Show as index from": each series divided by its own value in this year, x 100. */
  indexFrom: z.string().nullable().optional(),
  /** "Today's dollars": money divided by the CPI index (cpi_index), the first year shown = 1. */
  real: z.boolean().optional(),
  /** Value axis: "zero" (the default) always includes zero; "auto" fits the data. */
  axis: z.enum(["auto", "zero"]).optional(),
  /** Show the legend (default true). */
  legend: z.boolean().optional(),
});
export type ChartView = z.infer<typeof ChartView>;

export const ChartOptions = ChartView.extend({
  /** "Compare": a second copy of the chart beside this one, with its own options and versions. */
  beside: z
    .object({
      view: ChartView,
      /** The second chart's versions (its Version filter); null = the same as the first chart. */
      versions: z.array(z.string()).nullable(),
      /** Keep the two charts' year ranges together. */
      linkYears: z.boolean(),
    })
    .nullable()
    .optional(),
});
export type ChartOptions = z.infer<typeof ChartOptions>;

export const ChartSpec = z.object({
  id: z.string().min(1),
  title: z.string(),
  /** The result node the chart reads, e.g. "input:opex". */
  node: z.string().min(1),
  /** The fact column to add up. */
  measure: z.string().min(1),
  /** The column along the x axis, usually "FY". */
  x: z.string().min(1),
  /** The column that splits the data into series, or null for one total series. */
  series: z.string().nullable(),
  /** Keep only rows whose column value is in the list. An empty list keeps nothing. */
  filters: z.record(z.string(), z.array(z.string())).default({}),
  /** Drill-down: a hierarchy name and the members chosen so far, top first. Overrides `series`. */
  drill: z.object({ hierarchy: z.string(), path: z.array(z.string()) }).nullable().default(null),
  type: z.enum(["bar", "stacked", "line", "area"]).default("stacked"),
  /** A second version to compare against: drawn dashed in each series' colour and left out of the legend. */
  baseline: z.string().optional(),
  /** Show each series as a running total along the x axis, in x order. Off when left out. */
  cumulative: z.boolean().optional(),
  /**
   * Show a comparison instead of the levels (C08). "difference": this version's sums less the baseline's, by category;
   * this version is the first value of the Version filter that is not the baseline (Base when there is no filter).
   */
  compare: z.object({ baseline: z.string().min(1), mode: z.enum(["difference"]) }).nullable().optional(),
  /** The Chart options panel (C25): how the chart's own sums are shown. Optional, so older charts load unchanged. */
  options: ChartOptions.nullable().optional(),
});
export type ChartSpec = z.infer<typeof ChartSpec>;

/** What a chart draws: categories along x, and one list of values per series. Values are exact decimal text. */
export interface ChartData {
  categories: string[];
  series: {
    name: string;
    values: (string | null)[];
    /** The series column's value (e.g. "Terminal") when the name also carries a version; same colour across versions. */
    group?: string;
    /** The version this series belongs to, when several versions are shown. */
    version?: string;
  }[];
  /** The column used for series, after drill-down; null for a single total. */
  seriesColumn: string | null;
  /**
   * When several versions are shown: every version shown (natural order), the chosen one, drawn solid, and the
   * baseline, if one is chosen, drawn dashed and left out of the legend.
   */
  versions?: { list: string[]; primary: string; baseline?: string } | null;
  /**
   * Every value the series could take, and every version, before the user's filters (natural order). Colours are
   * given from these, so a series keeps its colour when a filter removes others.
   */
  domain?: { groups: string[]; versions: string[] };
  /** The unit of the values drawn (raw, e.g. "NZD000", "passengers", "$ per passenger"); null when unknown. */
  unit?: string | null;
  /** True when every series is a running total along the categories. */
  cumulative?: boolean;
  /**
   * Undated values ("All years"), kept off the x axis when it also holds financial years: one value per series, in
   * series order. Shown in their own line and table column, never as a category among the years.
   */
  allYears?: (string | null)[];
  /** Set when the values are a difference (ChartSpec `compare`): this version less the baseline. */
  difference?: { version: string; baseline: string };
}
