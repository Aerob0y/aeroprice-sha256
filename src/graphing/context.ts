/**
 * What a chart shows, in words, built from its spec and data: versions, drill path, split and filters. Used in the
 * chart subtitle and in exported file names, so a picture or CSV says what it is without the app around it (GRA-015).
 */
import type { ChartData, ChartSpec } from "../contracts/chart.js";
import { VERSION } from "./aggregate.js";

/** At most this many filter values are named; more read "4 of 9". */
const MAX_NAMED = 3;

/**
 * The parts of a chart's context, in reading order: the versions shown, the drill path and split ("Aero Development
 * Plan by Group"), and each active filter ("Pool: Airfield"). The unit, cumulative and baseline notes are added by the
 * chart itself. `values` gives every value a filtered column can take, so a filter can say "4 of 9".
 */
export function chartContext(spec: ChartSpec, data: ChartData | null, values?: (column: string) => string[]): string[] {
  const parts: string[] = [];
  const versions = data?.versions?.list.filter((v) => v !== data.versions?.baseline) ?? spec.filters[VERSION] ?? [];
  if (versions.length) parts.push(versions.join(", "));
  const split = data?.seriesColumn ?? spec.series;
  const path = spec.drill?.path ?? [];
  if (path.length) parts.push(`${path.join(" › ")}${split ? ` by ${split}` : ""}`);
  else if (split) parts.push(`by ${split}`);
  for (const [column, keep] of Object.entries(spec.filters)) {
    if (column === VERSION) continue;
    const all = values?.(column);
    if (all && all.length && all.every((v) => keep.includes(v))) continue;
    const named = keep.length <= MAX_NAMED ? keep.join(", ") : `${keep.length}${all?.length ? ` of ${all.length}` : ""} chosen`;
    parts.push(`${column}: ${keep.length ? named : "none"}`);
  }
  return parts;
}

/** Text as a file-name part: lower case, words joined by hyphens, nothing else. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A file name for an exported chart: the title, what it shows (context) and the date, in lower case with hyphens
 * (e.g. "capex-base-board-by-group-2026-12-10.png"). `date` is an ISO date (YYYY-MM-DD).
 */
export function exportFileName(title: string, context: string[], date: string, extension: string): string {
  const name = [title, ...context, date].map(slug).filter(Boolean).join("-").slice(0, 150).replace(/-+$/, "");
  return `${name || "chart"}.${extension}`;
}
