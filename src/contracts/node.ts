/**
 * Contract: CalcNode.
 * A calculation node is a pure function. It declares everything it reads; the
 * engine passes exactly those values in and nothing else.
 */
import type { SettingValue } from "./state.js";
import type { Table } from "./table.js";

export interface NodeReads {
  datasets: readonly string[];
  settings: readonly string[];
  nodes: readonly string[];
}

export interface NodeInputs {
  datasets: Readonly<Record<string, Table>>;
  settings: Readonly<Record<string, SettingValue>>;
  nodes: Readonly<Record<string, Table>>;
}

export interface CalcNode {
  /** Unique id, e.g. "volumes". */
  id: string;
  /** Bump when the node's logic changes, so cached results are not reused. */
  version: number;
  reads: NodeReads;
  run(inputs: NodeInputs): Table;
}
