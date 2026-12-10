/** The Southlake Regional dummy airport, bundled into the app so it opens with no upload. */
import marking from "../../data/southlake/marking.json";
import settings from "../../data/southlake/settings.json";
import { DatasetMarking } from "../contracts/marking.js";
import { parseCsv } from "../inputs/csv.js";
import { emptyState, type AppState } from "../state/app.js";

const files = import.meta.glob("../../data/southlake/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
export const southlakeCsvUrls = import.meta.glob("../../data/southlake/*.csv", { query: "?url", import: "default", eager: true }) as Record<string, string>;
export { default as templateXlsxUrl } from "../../templates/southlake-templates.xlsx?url";

export function southlakeAppState(): AppState {
  const state = emptyState("Southlake Regional (dummy data)");
  state.settings = { ...settings };
  for (const [dataset, m] of Object.entries(marking as Record<string, { file: string }>)) {
    const text = files[`../../data/southlake/${m.file}`];
    if (text === undefined) throw new Error(`Missing ${m.file}`);
    state.sources[dataset] = { fileName: m.file, raw: parseCsv(text), marking: DatasetMarking.parse({ ...m, dataset }) };
  }
  return state;
}
