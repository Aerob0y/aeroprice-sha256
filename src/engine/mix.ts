/**
 * Mixed runs: price the model with one or more datasets taken from another version (contract RunMix).
 *
 * The engine holds no version logic. The caller passes the calculation module's MixState, which turns the state
 * into one holding a single version named after the mix; the engine then runs it like any other state. Give each
 * mix its own Engine to keep its cache between runs, or reuse one: results are the same either way.
 */
import { mixLabel, RunMix as RunMixSchema, type MixedRun, type MixState, type RunMix } from "../contracts/run.js";
import type { ModelState } from "../contracts/state.js";
import type { Table } from "../contracts/table.js";
import type { Engine, RunOptions, RunReport } from "./engine.js";

export function runMix(engine: Engine, state: ModelState, mix: RunMix, toState: MixState, options: RunOptions = {}): MixedRun & { report: RunReport } {
  const parsed = RunMixSchema.parse(mix);
  const label = mixLabel(parsed);
  const report = engine.run(toState(state, parsed, label), options);
  const results: Record<string, Table> = {};
  if (!report.cancelled) for (const id of engine.order) if (engine.has(id) && !(id in report.errors)) results[id] = engine.result(id);
  return { label, mix: parsed, results, errors: { ...report.errors }, report };
}
