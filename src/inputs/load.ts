/** Read a CSV file's text and apply its marking: the whole Inputs path for one file. */
import { DatasetMarking } from "../contracts/marking.js";
import { parseCsv } from "./csv.js";
import { applyMarking, type MarkingResult } from "./marking.js";

export function loadCsv(text: string, marking: unknown): MarkingResult {
  return applyMarking(parseCsv(text), DatasetMarking.parse(marking));
}
