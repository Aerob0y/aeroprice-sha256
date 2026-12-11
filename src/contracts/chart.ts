/**
 * Contract: ChartSpec. Everything needed to draw a chart from a result table.
 * Saved in the model file, so a chart comes back exactly as it was.
 */
import { z } from "zod";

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
}
