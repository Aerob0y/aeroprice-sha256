/** Every calculation node the engine knows about. Order here does not matter. */
import type { CalcNode } from "../contracts/node.js";
import { timegrid } from "./nodes/timegrid.js";
import { volumes } from "./nodes/volumes.js";

export const allNodes: readonly CalcNode[] = [timegrid, volumes];
