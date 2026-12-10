/**
 * Contract: ModelState.
 * The single source of truth. The UI changes the model only by producing a new
 * ModelState; calculation reads it and never writes to it.
 */
import { z } from "zod";
import { Table } from "./table.js";

export const SettingValue = z.union([z.string(), z.number(), z.boolean()]);
export type SettingValue = z.infer<typeof SettingValue>;

export const ModelState = z.object({
  datasets: z.record(z.string(), Table),
  settings: z.record(z.string(), SettingValue),
});
export type ModelState = z.infer<typeof ModelState>;
