/** Every calculation node the engine knows about. */
import type { CalcNode } from "../contracts/node.js";
import type { Table } from "../contracts/table.js";
import { allocatedNode, allocationNode } from "./nodes/allocation.js";
import { chargeVolumesNode } from "./nodes/chargeVolumes.js";
import { inputNodes } from "./nodes/inputs.js";
import { timegrid } from "./nodes/timegrid.js";
import { volumes } from "./nodes/volumes.js";

/** The fixed starter nodes used by the golden tests. */
export const allNodes: readonly CalcNode[] = [timegrid, volumes];

const has = (t: Table | undefined, ...cols: string[]) => !!t && cols.every((c) => t.columns.some((x) => x.name === c));

/**
 * The nodes for a set of loaded datasets: the time grid, an input node per dataset with facts, and the
 * allocation and charge nodes where the datasets they need are loaded with the columns they need.
 */
export function modelNodes(datasets: Readonly<Record<string, Table>>): CalcNode[] {
  const nodes: CalcNode[] = [timegrid, ...inputNodes(datasets)];
  if (has(datasets.allocators, "From", "To", "Share")) {
    nodes.push(allocationNode);
    for (const name of Object.keys(datasets).sort()) {
      const t = datasets[name]!;
      if (name !== "allocators" && has(t, "Pool") && t.columns.some((c) => c.role === "date") && t.columns.some((c) => c.role === "fact")) {
        nodes.push(allocatedNode(name));
      }
    }
  }
  if (has(datasets.charges, "Charge", "Basis") && datasets.traffic?.columns.some((c) => c.role === "fact")) nodes.push(chargeVolumesNode);
  return nodes;
}
