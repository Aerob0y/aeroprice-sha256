/**
 * Contract: DatasetMarking.
 * What the user decides when they upload a file: which dataset it is, the role,
 * type and unit of each column, and the hierarchies built from its dimensions.
 * Saved in the model file, so re-uploading the same layout needs no re-marking.
 */
import { z } from "zod";
import { ColumnRole, ColumnType } from "./table.js";

export const ColumnMarking = z.object({
  name: z.string().min(1),
  role: z.union([ColumnRole, z.literal("ignore")]),
  type: ColumnType,
  unit: z.string().optional(),
});
export type ColumnMarking = z.infer<typeof ColumnMarking>;

/** A hierarchy is an ordered list of dimension columns, top level first, e.g. Division > Department > Cost centre. */
export const Hierarchy = z.object({
  name: z.string().min(1),
  levels: z.array(z.string().min(1)).min(1),
});
export type Hierarchy = z.infer<typeof Hierarchy>;

export const DatasetMarking = z.object({
  dataset: z.string().min(1),
  columns: z.array(ColumnMarking).min(1),
  hierarchies: z.array(Hierarchy).default([]),
});
export type DatasetMarking = z.infer<typeof DatasetMarking>;
