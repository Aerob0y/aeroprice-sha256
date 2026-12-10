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
  /**
   * Show a comparison instead of the levels (C08). "difference": this version's sums less the baseline's, by category;
   * this version is the first value of the Version filter that is not the baseline (Base when there is no filter).
   */
  compare: z.object({ baseline: z.string().min(1), mode: z.enum(["difference"]) }).nullable().optional(),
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
  /** When several versions are shown: every version shown (natural order) and the chosen one, drawn solid. */
  versions?: { list: string[]; primary: string } | null;
  /** Set when the values are a difference (ChartSpec `compare`): this version less the baseline. */
  difference?: { version: string; baseline: string };
}
