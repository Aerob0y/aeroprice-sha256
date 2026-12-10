/** Load the Southlake Regional dummy airport from data/southlake through the Inputs module. */
import { readFileSync } from "node:fs";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { loadCsv } from "../src/inputs/load.js";

const DIR = new URL("../data/southlake/", import.meta.url);

export const southlakeMarking = JSON.parse(readFileSync(new URL("marking.json", DIR), "utf8")) as Record<
  string,
  { file: string; dataset: string }
>;

export function southlakeDatasets(): Record<string, Table> {
  const out: Record<string, Table> = {};
  for (const [name, marking] of Object.entries(southlakeMarking)) {
    const { table, issues } = loadCsv(readFileSync(new URL(marking.file, DIR), "utf8"), marking);
    const errors = issues.filter((i) => i.level === "error");
    if (!table || errors.length) throw new Error(`${name}: ${errors.map((e) => `row ${e.row} ${e.message}`).join("; ")}`);
    out[name] = table;
  }
  return out;
}

export function southlakeState(): ModelState {
  return {
    datasets: southlakeDatasets(),
    settings: JSON.parse(readFileSync(new URL("settings.json", DIR), "utf8")),
  };
}
