/**
 * The logic of the engine worker, kept apart from `self` so it can be tested in Node.
 *
 * The worker keeps one Engine between runs so unchanged nodes are reused, and rebuilds it only when the set of
 * nodes changes. A newer request cancels the run in progress at its next node boundary. Each node's result is
 * posted as soon as it is done, so a chart whose inputs are ready updates before the rest of the model finishes.
 */
import { modelNodes } from "../calc/registry.js";
import type { ModelState } from "../contracts/state.js";
import type { Table } from "../contracts/table.js";
import { emptyReport, Engine, type NodeEvent, type RunReport } from "../engine/engine.js";

export interface WorkerRequest {
  id: number;
  model: ModelState;
}

/** One node is done in run `id`. `table` is absent when the node failed or was skipped. */
export interface NodeMessage {
  type: "node";
  id: number;
  node: string;
  status: NodeEvent["status"];
  table?: Table;
  error?: string;
}

/** Run `id` finished. Its results are the tables sent in its node messages. */
export interface DoneMessage {
  type: "done";
  id: number;
  report: RunReport;
  ms: number;
  error?: string;
}

export type WorkerMessage = NodeMessage | DoneMessage;

/** The latest completed run as the app shows it. */
export interface WorkerResponse {
  id: number;
  results: Record<string, Table>;
  report: RunReport;
  ms: number;
  error?: string;
}

export interface EngineHostOptions {
  post: (message: WorkerMessage) => void;
  /** Yield to the event loop between nodes, so a newer request can arrive. */
  pause: () => Promise<void>;
  now?: () => number;
}

/** Returns the request handler. A run that a newer request overtakes stops at its next node boundary and posts nothing more. */
export function createEngineHost({ post, pause, now = () => performance.now() }: EngineHostOptions) {
  let engine: Engine | null = null;
  let shape = "";
  let latest = -Infinity;

  return async function handle(req: WorkerRequest): Promise<void> {
    const { id, model } = req;
    latest = id;
    const t0 = now();
    try {
      const nodes = modelNodes(model.datasets);
      const nextShape = JSON.stringify(nodes.map((n) => [n.id, n.version, n.reads]));
      if (!engine || nextShape !== shape) {
        engine = new Engine(nodes);
        shape = nextShape;
      }
      const report = await engine.runAsync(model, {
        pause,
        cancelled: () => latest !== id,
        onNode: (e) => {
          const msg: NodeMessage = { type: "node", id, node: e.id, status: e.status };
          if (e.table) msg.table = e.table;
          if (e.error !== undefined) msg.error = e.error;
          post(msg);
        },
      });
      if (report.cancelled) return;
      post({ type: "done", id, report, ms: now() - t0 });
    } catch (e) {
      if (latest !== id) return;
      post({ type: "done", id, report: emptyReport(), ms: now() - t0, error: e instanceof Error ? e.message : String(e) });
    }
  };
}

/** What the app holds: the last completed run, and the nodes of the run in progress received so far. */
export interface EngineView {
  done: WorkerResponse | null;
  live: { id: number; tables: Record<string, Table | null> } | null;
}

export const emptyView: EngineView = { done: null, live: null };

/** Fold one worker message into the view. Messages from any run but `latest` are ignored. */
export function applyMessage(view: EngineView, msg: WorkerMessage, latest: number): EngineView {
  if (msg.id !== latest) return view;
  const live = view.live?.id === msg.id ? view.live : { id: msg.id, tables: {} };
  if (msg.type === "node") {
    return { ...view, live: { id: msg.id, tables: { ...live.tables, [msg.node]: msg.table ?? null } } };
  }
  const results: Record<string, Table> = {};
  for (const [n, t] of Object.entries(live.tables)) if (t) results[n] = t;
  const done: WorkerResponse = { id: msg.id, results, report: msg.report, ms: msg.ms };
  if (msg.error !== undefined) done.error = msg.error;
  return { done, live: null };
}

/** The results to show now: the last completed run, overlaid with every node of the current run that is already done. */
export function currentResult(view: EngineView): WorkerResponse | null {
  if (!view.live) return view.done;
  const results = { ...(view.done?.results ?? {}) };
  for (const [n, t] of Object.entries(view.live.tables)) {
    if (t) results[n] = t;
    else delete results[n];
  }
  return { ...(view.done ?? { id: view.live.id, report: emptyReport(), ms: 0 }), results };
}
