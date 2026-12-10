/**
 * Contract: run request for a mixed state.
 * A mix prices the model with every dataset from one base version except the
 * datasets named in `from`, which come from the version given for each. For
 * example `{ base: "Board", from: { traffic: "High pax" } }` is Board's model
 * with High pax traffic. Results of a mixed run carry the mix's label in place of
 * the version, so they can sit beside normal results.
 */
import { z } from "zod";
import type { ModelState } from "./state.js";
import type { Table } from "./table.js";

export const RunMix = z.object({
  /** The version every dataset comes from unless `from` names it. */
  base: z.string().min(1),
  /** Dataset name to the version it is taken from instead. */
  from: z.record(z.string().min(1), z.string().min(1)).default({}),
  /** Name for the mix's results. Defaults to `mixLabel`. */
  label: z.string().min(1).optional(),
});
export type RunMix = z.input<typeof RunMix>;

/**
 * The label of a mix: the base version, then each dataset taken from another version, by dataset name, e.g.
 * "Board + traffic from High pax". A mix with nothing taken from another version is labelled with the base alone.
 */
export function mixLabel(mix: RunMix): string {
  const m = RunMix.parse(mix);
  if (m.label) return m.label;
  const swaps = Object.keys(m.from)
    .sort()
    .filter((d) => m.from[d] !== m.base)
    .map((d) => `${d} from ${m.from[d]}`);
  return [m.base, ...swaps].join(" + ");
}

/**
 * Turns a model state and a mix into a state holding the one version `label`, each versioned dataset resolved
 * from the version the mix takes it from. Calculation provides it, because it owns version inheritance.
 */
export type MixState = (state: ModelState, mix: RunMix, label: string) => ModelState;

/** The result of a mixed run. */
export interface MixedRun {
  label: string;
  mix: RunMix;
  /** One result Table per node that has one; version columns hold `label`. */
  results: Record<string, Table>;
  /** Nodes that failed, with the message. */
  errors: Record<string, string>;
}
