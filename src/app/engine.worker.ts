/**
 * The engine runs here, in a background thread, so the screen never freezes
 * while the model recalculates. It keeps one Engine between runs so unchanged
 * nodes are reused, and rebuilds it only when the set of nodes changes.
 */
import { inputNodes } from "../calc/nodes/inputs.js";
import type { ModelState } from "../contracts/state.js";
import type { Table } from "../contracts/table.js";
import { Engine, type RunReport } from "../engine/engine.js";

export interface WorkerRequest {
  id: number;
  model: ModelState;
}
export interface WorkerResponse {
  id: number;
  results: Record<string, Table>;
  report: RunReport;
  ms: number;
  error?: string;
}

let engine: Engine | null = null;
let shape = "";

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const { id, model } = ev.data;
  const t0 = performance.now();
  try {
    const nodes = inputNodes(model.datasets);
    const nextShape = JSON.stringify(nodes.map((n) => [n.id, n.version, n.reads]));
    if (!engine || nextShape !== shape) {
      engine = new Engine(nodes);
      shape = nextShape;
    }
    const report = engine.run(model);
    const results: Record<string, Table> = {};
    for (const n of engine.order) if (engine.has(n)) results[n] = engine.result(n);
    const res: WorkerResponse = { id, results, report, ms: performance.now() - t0 };
    self.postMessage(res);
  } catch (e) {
    const empty: RunReport = { ran: [], reused: [], outputHashes: {}, errors: {}, skipped: [] };
    self.postMessage({ id, results: {}, report: empty, ms: performance.now() - t0, error: e instanceof Error ? e.message : String(e) } satisfies WorkerResponse);
  }
};
