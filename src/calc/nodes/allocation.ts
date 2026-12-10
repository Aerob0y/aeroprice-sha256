/**
 * Allocation (spec CALC-ALLOC). Allocators are a tree of any depth: each row
 * says what share of a node's cost goes to another node (From -> To, Share).
 * A node that receives cost may pass it on again, e.g.
 *   Corporate -> Airfield -> Airfield till -> General aviation -> Helicopters.
 * A node with no outgoing rows is an end point.
 *
 * Node "allocation": for every version, financial year and starting node, the
 * share that reaches each end point, with the route as Step 1..Step N columns.
 * Node "allocated:<dataset>": a cost dataset with a Pool column, spread along
 * those routes. Every amount that goes in comes out.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Column, Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { ALL_YEARS, inputNodeId } from "./inputs.js";

export const ALLOCATION = "allocation";
export const allocatedId = (dataset: string) => `allocated:${dataset}`;
const ANY_VERSION = "\u0000any";

interface Route {
  steps: string[];
  share: Decimal;
}

/** Routes from every node with outgoing rows, keyed by version (or ANY_VERSION), FY, start node. */
function routes(alloc: Table, fys: string[]): Map<string, Route[]> {
  const versioned = alloc.columns.some((c) => c.name === "Version");
  const byVersion = new Map<string, Table["rows"]>();
  for (const r of alloc.rows) {
    const v = versioned ? String(r.Version) : ANY_VERSION;
    byVersion.set(v, [...(byVersion.get(v) ?? []), r]);
  }
  const out = new Map<string, Route[]>();
  for (const [v, rows] of [...byVersion].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    for (const fy of fys) {
      // A node's dated rows for this year replace its undated rows.
      const edges = new Map<string, { to: string; share: Decimal }[]>();
      const dated = new Set(rows.filter((r) => r.FY === fy).map((r) => String(r.From)));
      for (const r of rows) {
        const from = String(r.From);
        const applies = r.FY === fy || ((r.FY === ALL_YEARS || r.FY === undefined) && !dated.has(from));
        if (!applies) continue;
        const share = new Decimal(String(r.Share ?? "0"));
        if (share.isNegative()) throw new Error(`allocators: ${from} to ${String(r.To)} has a negative share (${v === ANY_VERSION ? "" : `${v}, `}${fy})`);
        if (share.isZero()) continue;
        edges.set(from, [...(edges.get(from) ?? []), { to: String(r.To), share }]);
      }
      for (const [from, list] of edges) {
        const total = list.reduce((t, e) => t.plus(e.share), new Decimal(0));
        if (!total.equals(1)) {
          throw new Error(`allocators: shares from ${from} add to ${total.toString()}, not 1 (${v === ANY_VERSION ? "" : `${v}, `}${fy})`);
        }
      }
      const walk = (node: string, path: string[], share: Decimal, acc: Route[]) => {
        const next = edges.get(node);
        if (!next) {
          acc.push({ steps: path, share });
          return;
        }
        for (const e of [...next].sort((a, b) => (a.to < b.to ? -1 : 1))) {
          if (e.to === path[0] || path.includes(e.to)) throw new Error(`allocators: ${[...path, e.to].join(" -> ")} goes round in a loop (${fy})`);
          walk(e.to, [...path, e.to], share.times(e.share), acc);
        }
      };
      for (const start of [...edges.keys()].sort()) {
        const acc: Route[] = [];
        walk(start, [], new Decimal(1), acc);
        // The start node is checked for loops through its own name too.
        if (acc.some((a) => a.steps.includes(start))) throw new Error(`allocators: ${start} allocates back to itself (${fy})`);
        out.set(JSON.stringify([v, fy, start]), acc);
      }
    }
  }
  return out;
}

const stepCols = (n: number): Column[] => Array.from({ length: n }, (_, i) => ({ name: `Step ${i + 1}`, role: "dimension" as const, type: "string" as const }));

function fyList(timegrid: Table): string[] {
  return timegrid.rows.map((r) => String(r.fy));
}

export const allocationNode: CalcNode = {
  id: ALLOCATION,
  version: 1,
  reads: { datasets: [], settings: [], nodes: [inputNodeId("allocators"), "timegrid"] },
  run({ nodes }) {
    const all = routes(nodes[inputNodeId("allocators")]!, fyList(nodes.timegrid!));
    const depth = Math.max(1, ...[...all.values()].flat().map((r) => r.steps.length));
    const rows: Table["rows"] = [];
    for (const [key, list] of all) {
      const [v, fy, start] = JSON.parse(key) as [string, string, string];
      for (const r of list) {
        const row: Table["rows"][number] = { Version: v === ANY_VERSION ? null : v, FY: fy, Pool: start, "End point": r.steps.at(-1) ?? start };
        stepCols(depth).forEach((c, i) => (row[c.name] = r.steps[i] ?? null));
        row.Share = r.share.toString();
        rows.push(row);
      }
    }
    const steps = stepCols(depth);
    return {
      name: ALLOCATION,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Pool", role: "dimension", type: "string" },
        { name: "End point", role: "attribute", type: "string" },
        ...steps,
        { name: "Share", role: "fact", type: "decimal", unit: "share" },
      ],
      rows,
      hierarchies: [{ name: "Route", levels: steps.map((s) => s.name) }],
    };
  },
};

/**
 * Spread a table's amounts along the allocation routes of its Pool. The table is the
 * input node of a dataset, or another node (e.g. asset_roll) when `source` is given.
 */
export function allocatedNode(dataset: string, source: string = inputNodeId(dataset)): CalcNode {
  return {
    id: allocatedId(dataset),
    version: 1,
    reads: { datasets: [], settings: [], nodes: [source, ALLOCATION] },
    run({ nodes }) {
      const costs = nodes[source]!;
      const alloc = nodes[ALLOCATION]!;
      const steps = alloc.columns.filter((c) => c.name.startsWith("Step "));
      const byStart = new Map<string, Table["rows"]>();
      for (const r of alloc.rows) {
        const key = JSON.stringify([r.Version ?? ANY_VERSION, r.FY, r.Pool]);
        byStart.set(key, [...(byStart.get(key) ?? []), r]);
      }
      const facts = costs.columns.filter((c) => c.role === "fact" && (c.type === "decimal" || c.type === "integer"));
      const keep = costs.columns.filter((c) => c.role !== "fact");
      const rows: Table["rows"] = [];
      for (const r of costs.rows) {
        const pool = r.Pool === null || r.Pool === undefined ? null : String(r.Pool);
        const found = pool === null ? undefined : byStart.get(JSON.stringify([r.Version ?? ANY_VERSION, r.FY, pool])) ?? byStart.get(JSON.stringify([ANY_VERSION, r.FY, pool]));
        // A pool with no allocator rows keeps its cost: it is its own end point.
        const own = pool ?? "(no pool)";
        const routesFor = found ?? [{ Share: "1", "End point": own, ...Object.fromEntries(steps.map((s, i) => [s.name, i === 0 ? own : null])) }];
        for (const route of routesFor) {
          const out: Table["rows"][number] = {};
          for (const c of keep) out[c.name] = r[c.name] ?? null;
          out["End point"] = route["End point"] ?? null;
          for (const s of steps) out[s.name] = route[s.name] ?? null;
          for (const f of facts) {
            const v = r[f.name];
            out[f.name] = v === null || v === undefined ? null : new Decimal(String(v)).times(String(route.Share)).toString();
          }
          rows.push(out);
        }
      }
      return {
        name: allocatedId(dataset),
        columns: [...keep, { name: "End point", role: "attribute" as const, type: "string" as const }, ...steps, ...facts.map((f) => ({ ...f, type: "decimal" as const }))],
        rows,
        hierarchies: [...(costs.hierarchies ?? []), { name: "Route", levels: steps.map((s) => s.name) }],
      };
    },
  };
}
