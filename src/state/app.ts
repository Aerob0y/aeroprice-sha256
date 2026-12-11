/**
 * The app's model state and the edits that change it.
 *
 * The state keeps each uploaded file's raw cells and the user's marking of them,
 * not just the resulting table, so a marking can be changed later and a saved
 * file holds everything needed to rebuild the model. Every change is an Edit,
 * applied by `applyEdit` (pure) and recorded in the edit log.
 */
import { z } from "zod";
import { ChartSpec } from "../contracts/chart.js";
import { DatasetMarking } from "../contracts/marking.js";
import { SettingValue, type ModelState } from "../contracts/state.js";
import type { Table } from "../contracts/table.js";
import { applyMarking, type Issue } from "../inputs/marking.js";
import { FORMAT_VERSION, openAero } from "../storage/aero.js";

export const Source = z.object({
  /** Where it came from, e.g. "opex.csv" or "Budget.xlsx > Opex". */
  fileName: z.string(),
  /** Raw cells, header row first, all text. */
  raw: z.array(z.array(z.string())),
  marking: DatasetMarking,
});
export type Source = z.infer<typeof Source>;

export const Edit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("addSource"), dataset: z.string().min(1), source: Source }),
  z.object({ kind: z.literal("removeSource"), dataset: z.string() }),
  z.object({ kind: z.literal("setMarking"), dataset: z.string(), marking: DatasetMarking }),
  z.object({ kind: z.literal("setCell"), dataset: z.string(), row: z.number().int().min(1), col: z.number().int().min(0), value: z.string() }),
  z.object({ kind: z.literal("addRow"), dataset: z.string(), cells: z.array(z.string()) }),
  z.object({ kind: z.literal("deleteRow"), dataset: z.string(), row: z.number().int().min(1) }),
  z.object({ kind: z.literal("setSetting"), key: z.string(), value: SettingValue }),
  z.object({ kind: z.literal("saveChart"), chart: ChartSpec }),
  z.object({ kind: z.literal("removeChart"), id: z.string() }),
]);
export type Edit = z.infer<typeof Edit>;

export const LogEntry = z.object({ at: z.string(), edit: Edit });
export type LogEntry = z.infer<typeof LogEntry>;

export const AppState = z.object({
  name: z.string(),
  sources: z.record(z.string(), Source),
  settings: z.record(z.string(), SettingValue),
  charts: z.array(ChartSpec),
  log: z.array(LogEntry),
});
export type AppState = z.infer<typeof AppState>;

export const emptyState = (name = "New model"): AppState => ({
  name,
  sources: {},
  settings: { yearEndMonth: 6, firstFY: 2026, lastFY: 2032, pricingPeriods: "Period 1: FY2028-FY2032", cashFlowTiming: "mid-year", revenueDaysBeforeYearEnd: 148, expenditureDaysBeforeYearEnd: 182, priceEscalation: "CPI", firstYearDepreciation: "next-year", washupThreshold: 1000, washupMinimumMove: 1, washupExcludedGroups: "" },
  charts: [],
  log: [],
});

function need(state: AppState, dataset: string): Source {
  const s = state.sources[dataset];
  if (!s) throw new Error(`No dataset called "${dataset}"`);
  return s;
}

/** Apply one edit, returning a new state. The old state is not changed. `at` is the time to record in the log. */
export function applyEdit(state: AppState, edit: Edit, at: string): AppState {
  const e = Edit.parse(edit);
  const next: AppState = structuredClone(state);
  switch (e.kind) {
    case "addSource":
      if (next.sources[e.dataset]) throw new Error(`There is already a dataset called "${e.dataset}"`);
      next.sources[e.dataset] = { ...e.source, marking: { ...e.source.marking, dataset: e.dataset } };
      break;
    case "removeSource":
      need(next, e.dataset);
      delete next.sources[e.dataset];
      next.charts = next.charts.filter((c) => c.node !== `input:${e.dataset}`);
      break;
    case "setMarking":
      need(next, e.dataset).marking = { ...e.marking, dataset: e.dataset };
      break;
    case "setCell": {
      const src = need(next, e.dataset);
      const row = src.raw[e.row];
      if (!row) throw new Error(`Row ${e.row + 1} does not exist`);
      if (e.col >= row.length) throw new Error(`Column ${e.col + 1} does not exist`);
      row[e.col] = e.value;
      break;
    }
    case "addRow": {
      const src = need(next, e.dataset);
      const width = src.raw[0]?.length ?? 0;
      src.raw.push(Array.from({ length: width }, (_, i) => e.cells[i] ?? ""));
      break;
    }
    case "deleteRow": {
      const src = need(next, e.dataset);
      if (!src.raw[e.row]) throw new Error(`Row ${e.row + 1} does not exist`);
      src.raw.splice(e.row, 1);
      break;
    }
    case "setSetting":
      next.settings[e.key] = e.value;
      break;
    case "saveChart": {
      const i = next.charts.findIndex((c) => c.id === e.chart.id);
      if (i >= 0) next.charts[i] = e.chart;
      else next.charts.push(e.chart);
      break;
    }
    case "removeChart":
      next.charts = next.charts.filter((c) => c.id !== e.id);
      break;
  }
  next.log.push({ at, edit: e });
  return next;
}

/** A saved file once opened: its state brought up to date, and the settings that had to be added. */
export interface Opened {
  state: AppState;
  /** The format version the file was saved in. */
  formatVersion: number;
  /** Settings the file lacked, filled from the defaults of a new model. Empty for a current file. */
  added: { key: string; value: SettingValue }[];
}

/**
 * Steps that bring a saved state from one format version to the next, run on the
 * decrypted JSON before it is checked. Keyed by the version a step starts from.
 */
const MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  // 1 -> 2: same shape. Version 1 files can lack the pricing settings; upgradeState fills them.
  1: (raw) => raw,
};

/**
 * Bring a decrypted state saved in `formatVersion` up to date: run each format
 * step, check the shape, then add any setting a new model has and the file lacks,
 * with its default, as a logged setSetting edit at time `at`. A current, complete
 * state comes back unchanged.
 */
export function upgradeState(raw: unknown, formatVersion: number, at: string): Opened {
  if (formatVersion > FORMAT_VERSION) throw new Error("This file was saved by a newer version of the app");
  let data = raw;
  for (let v = formatVersion; v < FORMAT_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`Files in format version ${v} can no longer be opened`);
    data = step(data);
  }
  let state = AppState.parse(data);
  const defaults = emptyState().settings;
  const added: Opened["added"] = [];
  for (const key of Object.keys(defaults).sort()) {
    if (key in state.settings) continue;
    const value = defaults[key]!;
    state = applyEdit(state, { kind: "setSetting", key, value }, at);
    added.push({ key, value });
  }
  return { state, formatVersion, added };
}

/** Open an .aero file and bring it up to date (see upgradeState). */
export async function openAppState(text: string, password: string, at: string): Promise<Opened> {
  const { state, envelope } = await openAero(text, password);
  return upgradeState(state, envelope.formatVersion, at);
}

export interface DatasetStatus {
  table: Table | null;
  issues: Issue[];
}

/** Run the Inputs module over every source. Datasets with errors are left out of the model state. */
export function toModelState(state: AppState): { model: ModelState; status: Record<string, DatasetStatus> } {
  const datasets: Record<string, Table> = {};
  const status: Record<string, DatasetStatus> = {};
  for (const name of Object.keys(state.sources).sort()) {
    const src = state.sources[name]!;
    const result = applyMarking(src.raw, src.marking);
    status[name] = result;
    if (result.table) datasets[name] = result.table;
  }
  return { model: { datasets, settings: state.settings }, status };
}
