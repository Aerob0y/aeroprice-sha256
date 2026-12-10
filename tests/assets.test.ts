/** Asset roll-forward options: first-year depreciation, roll-forward continuity, revaluation by pool, charge profiles. */
import { describe, expect, it } from "vitest";
import { Decimal } from "../src/calc/decimal.js";
import { ASSET_ROLL, assetRollNode, revaluationApplies } from "../src/calc/nodes/assetRoll.js";
import { parameterLookup } from "../src/calc/parameters.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { modelNodes } from "../src/calc/registry.js";
import type { SettingValue } from "../src/contracts/state.js";
import type { Column, Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

type Row = Record<string, string | number | null>;
function table(name: string, rows: Row[], facts: string[] = []): Table {
  const names = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const columns: Column[] = names.map((n) => (facts.includes(n) ? { name: n, role: "fact", type: "decimal" } : { name: n, role: "dimension", type: "string" }));
  return { name, columns, rows };
}
const d = (v: unknown) => new Decimal(String(v));

const classes = table("c", [
  { "Class group": "Airfield", "Asset class": "Runway", "Life years": 4, Method: "Straight line", Revalued: "N" },
  { "Class group": "Airfield", "Asset class": "Lighting", "Life years": 3, Method: "Straight line", Revalued: "N" },
  { "Class group": "Land", "Asset class": "Land", "Life years": null, Method: "None", Revalued: "Y" },
], ["Life years"]);
const cpi = (from: number, to: number, rate = "0.02"): Row[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ Version: "Base", FY: `FY${from + i}`, Parameter: "CPI", Value: rate }));
const params = (extra: Row[] = []) => table("p", [{ Version: "Base", FY: "All years", Parameter: "WACC", Value: "0.08" }, ...cpi(2028, 2034), ...extra], ["Value"]);
const capexRow = (project: string, cls: string, amount: string, commissioned: string, pool = "Airfield", group = "Airfield"): Row => ({
  Version: "Base", FY: "FY2028", Project: project, "Class group": group, "Asset class": cls, Pool: pool, Amount: amount, "Commissioning date": commissioned,
});

function roll(opts: { assets?: Row[]; capex?: Row[]; params?: Table; settings?: Record<string, SettingValue> } = {}) {
  return assetRollNode.run({
    datasets: {},
    settings: { firstFY: 2028, lastFY: 2034, yearEndMonth: 6, firstYearDepreciation: "next-year", ...opts.settings },
    nodes: {
      [inputNodeId("assets")]: table("a", opts.assets ?? [], ["Opening book value", "Remaining life years"]),
      [inputNodeId("asset_classes")]: classes,
      [inputNodeId("capex")]: table("x", opts.capex ?? [], ["Amount"]),
      [inputNodeId("parameters")]: opts.params ?? params(),
    },
  }).rows;
}
const line = (rows: Table["rows"], asset: string) => rows.filter((r) => r.Asset === asset).map((r) => [r.FY, r.Opening, r.Additions, r.Depreciation, r.Closing]);
const sum = (rows: Table["rows"], col: string) => rows.reduce((s, r) => s.plus(d(r[col])), new Decimal(0));

describe("first-year depreciation convention", () => {
  const capex = [capexRow("Overlay", "Runway", "400", "2028-06-30")];

  it("starts depreciating the year after, half a year in, or a full year in the commissioning year, and fully depreciates under each (covers CALC-AST-005)", () => {
    expect(line(roll({ capex }), "Overlay")).toEqual([
      ["FY2028", "0", "400", "0", "400"],
      ["FY2029", "400", "0", "100", "300"],
      ["FY2030", "300", "0", "100", "200"],
      ["FY2031", "200", "0", "100", "100"],
      ["FY2032", "100", "0", "100", "0"],
    ]);
    expect(line(roll({ capex, settings: { firstYearDepreciation: "half-year" } }), "Overlay")).toEqual([
      ["FY2028", "0", "400", "50", "350"],
      ["FY2029", "350", "0", "100", "250"],
      ["FY2030", "250", "0", "100", "150"],
      ["FY2031", "150", "0", "100", "50"],
      ["FY2032", "50", "0", "50", "0"],
    ]);
    expect(line(roll({ capex, settings: { firstYearDepreciation: "full-year" } }), "Overlay")).toEqual([
      ["FY2028", "0", "400", "100", "300"],
      ["FY2029", "300", "0", "100", "200"],
      ["FY2030", "200", "0", "100", "100"],
      ["FY2031", "100", "0", "100", "0"],
    ]);
    // An amount that does not divide evenly still ends at exactly zero, with depreciation adding to the cost.
    for (const firstYearDepreciation of ["next-year", "half-year", "full-year"]) {
      const rows = roll({ capex: [capexRow("Lights", "Lighting", "100", "2029-06-30")], settings: { firstYearDepreciation } }).filter((r) => r.Asset === "Lights");
      expect(rows.at(-1)!.Closing, firstYearDepreciation).toBe("0");
      expect(sum(rows, "Depreciation").toString(), firstYearDepreciation).toBe("100");
    }
    expect(() => roll({ capex, settings: { firstYearDepreciation: "mid-year" } })).toThrow(/firstYearDepreciation must be one of next-year, half-year, full-year/);
  });
});

describe("roll-forward continuity on Southlake", () => {
  it("opens every year at the previous year's closing value, per line and per pool, for every version and convention (covers CALC-AST-006)", () => {
    for (const firstYearDepreciation of ["next-year", "half-year", "full-year"]) {
      const base = southlakeState();
      const state = { ...base, settings: { ...base.settings, firstYearDepreciation } };
      const engine = new Engine(modelNodes(state.datasets));
      expect(engine.run(state).errors).toEqual({});
      const rows = engine.result(ASSET_ROLL).rows;
      const first = Number(base.settings.firstFY);
      const last = Number(base.settings.lastFY);
      const versions = [...new Set(rows.map((r) => String(r.Version)))];
      expect(versions.sort()).toEqual(["Base", "Board", "High pax", "Tilt -2%", "Washup"]);
      for (const by of [["Version", "Asset", "Source", "Class group", "Asset class", "Pool"], ["Version", "Pool"]]) {
        const totals = new Map<string, Map<number, { opening: Decimal; closing: Decimal }>>();
        for (const r of rows) {
          const k = JSON.stringify(by.map((c) => r[c]));
          const years = totals.get(k) ?? new Map<number, { opening: Decimal; closing: Decimal }>();
          const fy = Number(String(r.FY).slice(2));
          const t = years.get(fy) ?? { opening: new Decimal(0), closing: new Decimal(0) };
          years.set(fy, { opening: t.opening.plus(d(r.Opening)), closing: t.closing.plus(d(r.Closing)) });
          totals.set(k, years);
        }
        for (const [k, years] of totals) {
          for (let fy = first; fy < last; fy++) {
            const closing = years.get(fy)?.closing ?? new Decimal(0);
            const opening = years.get(fy + 1)?.opening ?? new Decimal(0);
            expect(opening.equals(closing), `${firstYearDepreciation} ${k} FY${fy + 1}`).toBe(true);
          }
        }
      }
    }
  });
});

describe("revaluation by pool", () => {
  const land = (id: string, pool: string): Row => ({ "Asset ID": id, "Class group": "Land", "Asset class": "Land", Pool: pool, "Opening book value": "1000", "Remaining life years": null, "Disposal date": null });
  const reval = (rows: Table["rows"], asset: string) => rows.filter((r) => r.Asset === asset).map((r) => r.Revaluation);

  it("revalues a pool only where its Revalue parameter (or the all-pool one) is not 0, by version and year (covers CALC-AST-007)", () => {
    const p = parameterLookup(params([
      { Version: "Base", FY: "All years", Parameter: "Revalue: Dev", Value: "0" },
      { Version: "Base", FY: "FY2030", Parameter: "Revalue: Dev", Value: "1" },
      { Version: "Base", FY: "FY2031", Parameter: "Revalue", Value: "0" },
      { Version: "Base", FY: "FY2032", Parameter: "Revalue: Odd", Value: "0.5" },
    ]));
    expect(revaluationApplies(p, "Base", "FY2029", "Dev")).toBe(false);
    expect(revaluationApplies(p, "Base", "FY2030", "Dev")).toBe(true);
    expect(revaluationApplies(p, "Base", "FY2029", "Airfield")).toBe(true);
    expect(revaluationApplies(p, "Base", "FY2031", "Airfield")).toBe(false);
    expect(revaluationApplies(p, "Base", "FY2031", null)).toBe(false);
    expect(() => revaluationApplies(p, "Base", "FY2032", "Odd")).toThrow(/Revalue: Odd for Base, FY2032 must be 1 \(revalue\) or 0/);

    const rows = roll({ assets: [land("L1", "Airfield"), land("L2", "Dev")], params: params([{ Version: "Base", FY: "All years", Parameter: "Revalue: Dev", Value: "0" }]) });
    expect(reval(rows, "L1")).toEqual(["20", "20.4", "20.808", "21.22416", "21.6486432", "22.081616064", "22.52324838528"]);
    expect(reval(rows, "L2").every((v) => v === "0")).toBe(true);
    expect(rows.filter((r) => r.Asset === "L2").every((r) => r.Closing === "1000")).toBe(true);
  });

  it("switches a Southlake pool off while the others still revalue", () => {
    const state = southlakeState();
    const wacc = state.datasets.parameters!.rows.find((r) => r.Version === "Base" && r.Parameter === "WACC")!;
    state.datasets.parameters!.rows.push({ ...wacc, Parameter: "Revalue: Commercial", Value: "0" });
    const engine = new Engine(modelNodes(state.datasets));
    expect(engine.run(state).errors).toEqual({});
    const rows = engine.result(ASSET_ROLL).rows.filter((r) => r.Version === "Base");
    const byPool = (pool: string) => sum(rows.filter((r) => r.Pool === pool), "Revaluation");
    expect(byPool("Commercial").isZero()).toBe(true);
    expect(byPool("Airfield").gt(0)).toBe(true);
  });
});

describe("CPI across the horizon", () => {
  it("stops with an error naming the version and year when CPI is missing for a model year, instead of using 0 (covers CALC-AST-008)", () => {
    const land: Row = { "Asset ID": "L1", "Class group": "Land", "Asset class": "Land", Pool: "Airfield", "Opening book value": "1000", "Remaining life years": null, "Disposal date": null };
    const gap = table("p", [{ Version: "Base", FY: "All years", Parameter: "WACC", Value: "0.08" }, ...cpi(2028, 2034).filter((r) => r.FY !== "FY2034")], ["Value"]);
    expect(() => roll({ assets: [land], params: gap })).toThrow(/no CPI for Base, FY2034/);
    // A line that starts later (zero opening before) does not hide the gap either.
    const late = table("p", [{ Version: "Base", FY: "All years", Parameter: "WACC", Value: "0.08" }, ...cpi(2028, 2034).filter((r) => r.FY !== "FY2028")], ["Value"]);
    expect(() => roll({ capex: [capexRow("Land buy", "Land", "500", "2030-06-30", "Airfield", "Land")], params: late })).toThrow(/no CPI for Base, FY2028/);
    // With no revalued line, CPI is not needed by the roll-forward.
    expect(() => roll({ capex: [capexRow("Overlay", "Runway", "400", "2028-06-30")], params: late })).not.toThrow();

    const state = southlakeState();
    const p = state.datasets.parameters!;
    p.rows = p.rows.filter((r) => !(r.Parameter === "CPI" && String(r.Date).startsWith("2031")));
    const engine = new Engine(modelNodes(state.datasets));
    expect(engine.run(state).errors[ASSET_ROLL]).toMatch(/no CPI for Base, FY2032/);
  });
});
