/**
 * Engine core. Runs calculation nodes in dependency order and reuses a node's
 * cached result whenever its input hash has not changed.
 *
 * Input hash of a node = hash(node id, node version, the datasets and settings
 * it declares, and the output hashes of the nodes it reads). If none of those
 * changed, the result cannot have changed, so the node is not run.
 */
import type { CalcNode, NodeInputs } from "../contracts/node.js";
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

  run(state: ModelState): RunReport {
    const report: RunReport = { ran: [], reused: [], outputHashes: {} };
    for (const id of this.graph.order) {
      const node = this.graph.nodes.get(id)!;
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
      if (cached && cached.inputHash === inputHash) {
        report.reused.push(id);
      } else {
        const table = parseTable(node.run(inputs));
        this.cache.set(id, { table, inputHash, outputHash: hashValue(table) });
        report.ran.push(id);
      }
      report.outputHashes[id] = this.cache.get(id)!.outputHash;
    }
    return report;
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

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
