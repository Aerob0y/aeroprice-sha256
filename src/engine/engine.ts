/**
 * Engine core. Runs calculation nodes in dependency order and reuses a node's
 * cached result whenever its input hash has not changed.
 *
 * Input hash of a node = hash(node id, node version, the datasets and settings
 * it declares, and the output hashes of the nodes it reads). If none of those
 * changed, the result cannot have changed, so the node is not run.
 */
import { WARNING_COLUMN, type CalcNode, type NodeInputs } from "../contracts/node.js";
import type { ModelState } from "../contracts/state.js";
import { parseTable, type Table } from "../contracts/table.js";
import { buildGraph, type Graph } from "./graph.js";
import { hashValue } from "./sha256.js";

export interface NodeResult {
  table: Table;
  inputHash: string;
  outputHash: string;
}

export interface RunReport {
  /** Nodes that were calculated in this run, in order. */
  ran: string[];
  /** Nodes whose cached result was reused. */
  reused: string[];
  /** Output hash per node after the run. */
  outputHashes: Record<string, string>;
  /** Nodes that failed, with the message; their dependents are skipped. */
  errors: Record<string, string>;
  /** Nodes not run because a node they read failed. */
  skipped: string[];
  /** Warnings per node, from the rows of a result with a Warning column (ran or reused); nodes without warnings are left out. */
  warnings: Record<string, string[]>;
  /**
   * True when the run was cancelled at a node boundary. Nodes not reached keep
   * whatever result an earlier run left; the next run recalculates them only if
   * their input hash differs, so a cancelled run never leaves the cache wrong.
   */
  cancelled?: boolean;
}

/** What happened to one node, sent as soon as that node is done. */
export interface NodeEvent {
  id: string;
  status: "ran" | "reused" | "failed" | "skipped";
  /** The node's result, when it has one (ran or reused). */
  table?: Table;
  outputHash?: string;
  error?: string;
}

export interface RunOptions {
  /** Checked before each node; returning true stops the run there. */
  cancelled?: () => boolean;
  /** Called after each node, in run order. */
  onNode?: (event: NodeEvent) => void;
}

export interface AsyncRunOptions extends RunOptions {
  /** Awaited before each node, so newer requests can arrive (for example a macrotask yield in a worker). */
  pause?: () => Promise<void>;
}

export class Engine {
  private readonly graph: Graph;
  private readonly cache = new Map<string, NodeResult>();

  constructor(nodes: readonly CalcNode[]) {
    this.graph = buildGraph(nodes);
  }

  get order(): readonly string[] {
    return this.graph.order;
  }

  result(id: string): Table {
    const r = this.cache.get(id);
    if (!r) throw new Error(`No result for node ${id}; run the engine first`);
    return r.table;
  }

  run(state: ModelState, options: RunOptions = {}): RunReport {
    const report = emptyReport();
    for (const _ of this.steps(state, report, options.onNode)) {
      if (options.cancelled?.()) {
        report.cancelled = true;
        break;
      }
    }
    return report;
  }

  /** Like `run`, but awaits `pause` before each node so a newer edit can cancel it at a node boundary. */
  async runAsync(state: ModelState, options: AsyncRunOptions = {}): Promise<RunReport> {
    const report = emptyReport();
    for (const _ of this.steps(state, report, options.onNode)) {
      if (options.pause) await options.pause();
      if (options.cancelled?.()) {
        report.cancelled = true;
        break;
      }
    }
    return report;
  }

  /** Walk the nodes in order; yields before each node, which is where a run can be cancelled. */
  private *steps(state: ModelState, report: RunReport, onNode?: (event: NodeEvent) => void): Generator<void> {
    const failed = new Set<string>();
    for (const id of this.graph.order) {
      yield;
      const node = this.graph.nodes.get(id)!;
      if (node.reads.nodes.some((n) => failed.has(n))) {
        failed.add(id);
        this.cache.delete(id);
        report.skipped.push(id);
        onNode?.({ id, status: "skipped" });
        continue;
      }
      try {
        const status = this.runNode(node, state, report);
        const r = this.cache.get(id)!;
        onNode?.({ id, status, table: r.table, outputHash: r.outputHash });
      } catch (e) {
        failed.add(id);
        this.cache.delete(id);
        const error = e instanceof Error ? e.message : String(e);
        report.errors[id] = error;
        onNode?.({ id, status: "failed", error });
      }
    }
  }

  /** Run one node, or reuse its cached result, and record what happened. */
  private runNode(node: CalcNode, state: ModelState, report: RunReport): "ran" | "reused" {
    const id = node.id;
    {
      const inputs = this.collectInputs(node, state);
      const inputHash = hashValue({
        id: node.id,
        version: node.version,
        datasets: inputs.datasets,
        settings: inputs.settings,
        nodes: Object.fromEntries(
          node.reads.nodes.map((n) => [n, this.cache.get(n)!.outputHash]),
        ),
      });
      const cached = this.cache.get(id);
      const status = cached && cached.inputHash === inputHash ? "reused" : "ran";
      if (status === "reused") {
        report.reused.push(id);
      } else {
        const table = parseTable(node.run(inputs));
        this.cache.set(id, { table, inputHash, outputHash: hashValue(table) });
        report.ran.push(id);
      }
      const result = this.cache.get(id)!;
      report.outputHashes[id] = result.outputHash;
      if (result.table.columns.some((c) => c.name === WARNING_COLUMN)) {
        const found = result.table.rows.map((r) => r[WARNING_COLUMN]).filter((w) => w !== null && w !== undefined && w !== "").map(String);
        if (found.length) report.warnings[id] = found;
      }
      return status;
    }
  }

  /** Whether a node has a current result. */
  has(id: string): boolean {
    return this.cache.has(id);
  }

  private collectInputs(node: CalcNode, state: ModelState): NodeInputs {
    const datasets: Record<string, Table> = {};
    for (const d of node.reads.datasets) {
      const t = state.datasets[d];
      if (!t) throw new Error(`Node ${node.id} needs dataset ${d}, which is not loaded`);
      datasets[d] = t;
    }
    const settings: NodeInputs["settings"] = {};
    for (const s of node.reads.settings) {
      const v = state.settings[s];
      if (v === undefined) throw new Error(`Node ${node.id} needs setting ${s}, which is not set`);
      (settings as Record<string, unknown>)[s] = v;
    }
    const nodes: Record<string, Table> = {};
    for (const n of node.reads.nodes) nodes[n] = this.cache.get(n)!.table;
    // Frozen copies: a node cannot change its inputs.
    return deepFreeze(structuredClone({ datasets, settings, nodes }));
  }
}

export function emptyReport(): RunReport {
  return { ran: [], reused: [], outputHashes: {}, errors: {}, skipped: [], warnings: {} };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
