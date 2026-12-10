/**
 * Asset roll-forward (spec CALC-AST). Node "asset_roll": for every priced
 * version and financial year, each asset line's opening value, additions,
 * revaluation, depreciation, disposals and closing value ($000).
 *
 * Lines are the existing assets (the `assets` dataset, values at the start of
 * the first model year) and the capital plan (`capex`, one line per project,
 * asset class, pool and commissioning year). Rules:
 *   - Capex is added to the closing value of the year it is commissioned in;
 *     depreciation starts the year after, over the asset class life.
 *   - Revalued classes are indexed by that year's CPI on the opening value.
 *   - Straight line: (opening + revaluation) / remaining life at the start of the year.
 *     Method "None" or no life: not depreciated.
 *   - An asset with a disposal date leaves at the end of that year at its
 *     remaining value (shown as Disposals).
 *   - Opening gross: the gross value in service at the start of the year: an existing
 *     asset's Cost (its opening book value if Cost is blank), capex from the year after
 *     it is commissioned, plus revaluations to date; a disposed asset leaves after its
 *     disposal year. Used by development-charge price profiles (CALC-PRC-009).
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { intSetting } from "../settings.js";
import { financialYearOf, fyLabel } from "../time.js";
import { inputNodeId } from "./inputs.js";

export const ASSET_ROLL = "asset_roll";
const ZERO = new Decimal(0);

interface Line {
  version: string | null;
  asset: string;
  source: string;
  classGroup: string;
  assetClass: string;
  pool: string | null;
  opening: Decimal;
  /** Gross value at the start of the first model year (existing assets). */
  gross: Decimal;
  /** Remaining life at the start of `lifeFrom`; null = not depreciated. */
  life: number | null;
  lifeFrom: number;
  addedIn: number | null;
  added: Decimal;
  disposedIn: number | null;
  revalued: boolean;
}

const dec = (v: unknown) => (v === null || v === undefined || v === "" ? ZERO : new Decimal(String(v)));

export const assetRollNode: CalcNode = {
  id: ASSET_ROLL,
  version: 3,
  reads: {
    datasets: [],
    settings: ["firstFY", "lastFY", "yearEndMonth"],
    nodes: [inputNodeId("assets"), inputNodeId("asset_classes"), inputNodeId("capex"), inputNodeId("parameters")],
  },
  run({ settings, nodes }) {
    const first = intSetting(settings, "firstFY");
    const last = intSetting(settings, "lastFY");
    const yem = intSetting(settings, "yearEndMonth");
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
    const classes = new Map<string, { life: number | null; depreciates: boolean; revalued: boolean }>();
    for (const c of nodes[inputNodeId("asset_classes")]!.rows) {
      const life = c["Life years"] === null || c["Life years"] === undefined ? null : Number(c["Life years"]);
      classes.set(JSON.stringify([c["Class group"], c["Asset class"]]), {
        life,
        depreciates: String(c.Method ?? "") !== "None" && life !== null,
        revalued: String(c.Revalued ?? "").toUpperCase() === "Y",
      });
    }
    const classOf = (group: unknown, cls: unknown, who: string) => {
      const c = classes.get(JSON.stringify([group, cls]));
      if (!c) throw new Error(`asset_roll: ${who} has asset class ${String(group)} / ${String(cls)}, which is not in asset_classes`);
      return c;
    };
    const fyOf = (d: unknown) => (d === null || d === undefined || d === "" ? null : financialYearOf(String(d), yem));

    const lines: Line[] = [];
    for (const a of nodes[inputNodeId("assets")]!.rows) {
      const id = String(a["Asset ID"]);
      const c = classOf(a["Class group"], a["Asset class"], id);
      const remaining = a["Remaining life years"];
      lines.push({
        version: null,
        asset: id,
        source: "Existing",
        classGroup: String(a["Class group"]),
        assetClass: String(a["Asset class"]),
        pool: a.Pool === null || a.Pool === undefined ? null : String(a.Pool),
        opening: dec(a["Opening book value"]),
        gross: a.Cost === null || a.Cost === undefined || a.Cost === "" ? dec(a["Opening book value"]) : dec(a.Cost),
        life: c.depreciates && remaining !== null && remaining !== undefined ? Number(remaining) : null,
        lifeFrom: first,
        addedIn: null,
        added: ZERO,
        disposedIn: fyOf(a["Disposal date"]),
        revalued: c.revalued,
      });
    }
    // Capex: add up spend by version, project, class, pool and commissioning year.
    const capex = new Map<string, Line>();
    for (const r of nodes[inputNodeId("capex")]!.rows) {
      const version = String(r.Version);
      if (!params.versions.includes(version)) continue;
      const project = String(r.Project);
      const when = fyOf(r["Commissioning date"]);
      if (when === null) throw new Error(`asset_roll: ${project} (${version}) has no commissioning date`);
      if (when < first) throw new Error(`asset_roll: ${project} (${version}) is commissioned before FY${first}; list it in assets instead`);
      const c = classOf(r["Class group"], r["Asset class"], project);
      const key = JSON.stringify([version, project, r["Class group"], r["Asset class"], r.Pool ?? null, when]);
      const line = capex.get(key) ?? {
        version,
        asset: project,
        source: "Capital plan",
        classGroup: String(r["Class group"]),
        assetClass: String(r["Asset class"]),
        pool: r.Pool === null || r.Pool === undefined ? null : String(r.Pool),
        opening: ZERO,
        gross: ZERO,
        life: c.depreciates ? c.life : null,
        lifeFrom: when + 1,
        addedIn: when,
        added: ZERO,
        disposedIn: null,
        revalued: c.revalued,
      };
      line.added = line.added.plus(dec(r.Amount));
      capex.set(key, line);
    }

    const rows: Table["rows"] = [];
    for (const version of params.versions) {
      const mine = [...lines, ...[...capex.values()].filter((l) => l.version === version)];
      for (const l of mine) {
        let opening = l.opening;
        let gross = l.gross;
        for (let fy = first; fy <= last; fy++) {
          if (l.disposedIn !== null && fy > l.disposedIn) break;
          const additions = fy === l.addedIn ? l.added : ZERO;
          const revaluation = l.revalued && !opening.isZero() ? opening.times(params.need(version, fyLabel(fy), "CPI")) : ZERO;
          let depreciation = ZERO;
          if (l.life !== null && fy >= l.lifeFrom) {
            const remaining = l.life - (fy - l.lifeFrom);
            if (remaining >= 1) depreciation = opening.plus(revaluation).dividedBy(remaining);
          }
          let closing = opening.plus(additions).plus(revaluation).minus(depreciation);
          const disposals = fy === l.disposedIn ? closing : ZERO;
          closing = closing.minus(disposals);
          if (!(opening.isZero() && additions.isZero() && closing.isZero() && disposals.isZero() && gross.isZero())) {
            rows.push({
              Version: version,
              FY: fyLabel(fy),
              Asset: l.asset,
              Source: l.source,
              "Class group": l.classGroup,
              "Asset class": l.assetClass,
              Pool: l.pool,
              Opening: opening.toString(),
              Additions: additions.toString(),
              Revaluation: revaluation.toString(),
              Depreciation: depreciation.toString(),
              Disposals: disposals.toString(),
              Closing: closing.toString(),
              "Opening gross": gross.toString(),
            });
          }
          opening = closing;
          gross = gross.plus(additions).plus(revaluation);
        }
      }
    }
    const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
    return {
      name: ASSET_ROLL,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Asset", role: "dimension", type: "string" },
        { name: "Source", role: "attribute", type: "string" },
        { name: "Class group", role: "dimension", type: "string" },
        { name: "Asset class", role: "dimension", type: "string" },
        { name: "Pool", role: "attribute", type: "string" },
        money("Closing"),
        money("Opening"),
        money("Additions"),
        money("Revaluation"),
        money("Depreciation"),
        money("Disposals"),
        money("Opening gross"),
      ],
      rows,
      hierarchies: [{ name: "Asset classes", levels: ["Class group", "Asset class"] }],
    };
  },
};
