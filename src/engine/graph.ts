/**
 * Dependency graph of calculation nodes. Built once from the nodes' declared
 * reads. Refuses duplicate ids, unknown dependencies and cycles.
 */
import type { CalcNode } from "../contracts/node.js";

export interface Graph {
  /** Node ids in an order where every node comes after all nodes it reads. Ties broken alphabetically. */
  order: readonly string[];
  nodes: ReadonlyMap<string, CalcNode>;
  /** For each node, the nodes that read it directly. */
  dependents: ReadonlyMap<string, readonly string[]>;
}

export function buildGraph(nodeList: readonly CalcNode[]): Graph {
  const nodes = new Map<string, CalcNode>();
  for (const n of nodeList) {
    if (nodes.has(n.id)) throw new Error(`Duplicate node id: ${n.id}`);
    nodes.set(n.id, n);
  }
  const dependents = new Map<string, string[]>([...nodes.keys()].map((id) => [id, []]));
  const remaining = new Map<string, number>();
  for (const n of nodes.values()) {
    for (const dep of n.reads.nodes) {
      if (!nodes.has(dep)) throw new Error(`Node ${n.id} reads unknown node ${dep}`);
      dependents.get(dep)!.push(n.id);
    }
    remaining.set(n.id, new Set(n.reads.nodes).size);
  }
  // Kahn's algorithm with a sorted ready list, so the order is the same every run.
  const ready = [...remaining].filter(([, c]) => c === 0).map(([id]) => id).sort();
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const d of [...new Set(dependents.get(id)!)].sort()) {
      const left = remaining.get(d)! - 1;
      remaining.set(d, left);
      if (left === 0) {
        ready.push(d);
        ready.sort();
      }
    }
  }
  if (order.length !== nodes.size) {
    const stuck = [...remaining].filter(([, c]) => c > 0).map(([id]) => id).sort();
    throw new Error(`Dependency cycle among nodes: ${stuck.join(", ")}`);
  }
  for (const [k, v] of dependents) dependents.set(k, [...new Set(v)].sort());
  return { order, nodes, dependents };
}
