/** Residual (implied) RAB levelisation across pricing periods (spec CALC-RAB). */
import { describe, expect, it } from "vitest";
import { Decimal } from "../src/calc/decimal.js";
import { BUILDING_BLOCKS } from "../src/calc/nodes/buildingBlocks.js";
import { CHARGE_VOLUMES } from "../src/calc/nodes/chargeVolumes.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { PERIODS } from "../src/calc/nodes/periods.js";
import { makePricesNode, PRICES } from "../src/calc/nodes/prices.js";
import { RESIDUAL_RAB } from "../src/calc/nodes/residualRab.js";
import { modelNodes } from "../src/calc/registry.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

const d = (v: unknown) => new Decimal(String(v));
const ONE = new Decimal(1);
const close = (a: Decimal, b: Decimal | string | number = 0, tol = "1e-18") => a.minus(b).abs().lte(tol);

function run(state: ModelState) {
  const engine = new Engine(modelNodes(state.datasets));
  const report = engine.run(state);
  return { engine, report };
}
const twoPeriods = (): ModelState => {
  const state = southlakeState();
  return { ...state, settings: { ...state.settings, pricingPeriods: "PSE4: FY2028-FY2030; PSE5: FY2031-FY2032" } };
};

describe("residual RAB on Southlake with two pricing periods", () => {
  const state = twoPeriods();
  const { engine, report } = run(state);
  const rows = engine.result(RESIDUAL_RAB).rows;
  const params = engine.result(inputNodeId("parameters")).rows;
  const param = (version: string, name: string, fy: string) => {
    const of = params.filter((r) => r.Version === version && r.Parameter === name);
    const hit = of.find((r) => r.FY === fy) ?? of.find((r) => r.FY === "All years");
    return hit ? d(hit.Value) : new Decimal(0);
  };
  const keys = [...new Set(rows.map((r) => JSON.stringify([r.Version, r.Charge])))].map((k) => JSON.parse(k) as [string, string]);
  const series = (v: string, c: string) => rows.filter((r) => r.Version === v && r.Charge === c);

  it("solves one level path over the whole horizon on the period's escalation and rolls RAB* from the straight-line opening value (covers CALC-RAB-001)", () => {
    expect(report.errors).toEqual({});
    expect(new Set(rows.map((r) => r.FY))).toEqual(new Set(["FY2028", "FY2029", "FY2030", "FY2031", "FY2032"]));
    for (const [v, c] of keys) {
      const s = series(v, c);
      expect(d(s[0]!["Opening RAB*"]).equals(d(s[0]!["Opening RAB"]))).toBe(true);
      // One price path across the period boundary: price / index is the same every year.
      const level = d(s[0]!["Levelised price"]);
      for (const r of s) {
        if (d(r.Volume).isZero()) continue;
        expect(close(d(r["Levelised price"]).dividedBy(d(r["Price index"])), level)).toBe(true);
        expect(close(d(r["Levelised revenue"]), d(r["Levelised price"]).times(d(r.Volume)).dividedBy(1000))).toBe(true);
      }
    }
    // The model prices restart at each period; the levelised path does not.
    const base = series("Base", "International passenger");
    expect(base.map((r) => r.Period)).toEqual(["PSE4", "PSE4", "PSE4", "PSE5", "PSE5"]);
    expect(d(base[3]!["Levelised price"]).equals(d(base[3]!["Model price"]))).toBe(false);
  });

  it("closes RAB* at the straight-line RAB at the end of the horizon (covers CALC-RAB-002)", () => {
    for (const [v, c] of keys) {
      const last = series(v, c).at(-1)!;
      expect(close(d(last["Closing RAB*"]), d(last["Closing RAB"]))).toBe(true);
      expect(close(d(last.Deferral))).toBe(true);
    }
    // Somewhere before the end the two differ: levelising moved value between periods.
    expect(rows.some((r) => !close(d(r.Deferral), 0, "1"))).toBe(true);
  });

  it("gives straight-line RAB + after-tax deferral compounded at the WACC = RAB* every year, and implied depreciation from the roll (covers CALC-RAB-003)", () => {
    for (const [v, c] of keys) {
      let deferral = new Decimal(0);
      for (const r of series(v, c)) {
        const wacc = param(v, "WACC", String(r.FY));
        const tax = param(v, "Tax rate", String(r.FY));
        deferral = deferral.times(ONE.plus(wacc)).plus(d(r["Revenue requirement"]).minus(d(r["Levelised revenue"])).times(ONE.minus(tax)));
        expect(close(d(r.Deferral), deferral)).toBe(true);
        expect(close(d(r["Closing RAB"]).plus(deferral), d(r["Closing RAB*"]))).toBe(true);
        expect(close(d(r["Opening RAB*"]).minus(d(r["Opening RAB"])).times(ONE.plus(wacc)).plus(d(r["Revenue requirement"]).minus(d(r["Levelised revenue"])).times(ONE.minus(tax))), d(r.Deferral))).toBe(true);
      }
    }
  });

  it("reproduces the long path when the short-period engine is fed the requirement on RAB* (covers CALC-RAB-004)", () => {
    for (const r of rows) expect(close(d(r["Requirement on RAB*"]), d(r["Levelised revenue"]))).toBe(true);
    // Feed the normal prices node a requirement built on RAB*: one end point per charge, so each charge carries its own RAB*.
    const levelised = new Set(rows.map((r) => String(r.Charge)));
    const charges: Table = { ...state.datasets.charges!, rows: state.datasets.charges!.rows.filter((c) => levelised.has(String(c.Charge))).map((c) => ({ ...c, Recovers: c.Charge ?? null, Share: null })) };
    const blocks: Table = {
      name: BUILDING_BLOCKS,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "End point", role: "dimension", type: "string" },
        { name: "Revenue requirement", role: "fact", type: "decimal", unit: "$000" },
      ],
      rows: rows.map((r) => ({ Version: r.Version ?? null, FY: r.FY ?? null, "End point": r.Charge ?? null, "Revenue requirement": r["Requirement on RAB*"] ?? null })),
    };
    const shortSettings = makePricesNode(false).reads.settings;
    const short = makePricesNode(false).run({
      datasets: { charges },
      settings: Object.fromEntries(Object.entries(state.settings).filter(([k]) => shortSettings.includes(k))),
      nodes: {
        [BUILDING_BLOCKS]: blocks,
        [CHARGE_VOLUMES]: engine.result(CHARGE_VOLUMES),
        [PERIODS]: engine.result(PERIODS),
        [inputNodeId("parameters")]: engine.result(inputNodeId("parameters")),
      },
    });
    let compared = 0;
    for (const r of rows) {
      const p = short.rows.find((x) => x.Version === r.Version && x.FY === r.FY && x.Charge === r.Charge)!;
      expect(close(d(p.Price), d(r["Levelised price"]))).toBe(true);
      compared++;
    }
    expect(compared).toBe(rows.length);
    // The model's own prices (on the straight-line RAB) are a different path.
    expect(engine.result(PRICES).rows.filter((p) => levelised.has(String(p.Charge))).some((p) => {
      const r = rows.find((x) => x.Version === p.Version && x.FY === p.FY && x.Charge === p.Charge)!;
      return !close(d(p.Price), d(r["Levelised price"]), "1e-6");
    })).toBe(true);
  });
});

describe("residual RAB edge cases", () => {
  it("with one pricing period gives the model prices and RAB* = RAB at the period end; periods with a gap are an error; charges with their own terms are left out (covers CALC-RAB-005, CALC-RAB-006)", () => {
    const { engine, report } = run(southlakeState());
    expect(report.errors).toEqual({});
    const rows = engine.result(RESIDUAL_RAB).rows;
    // Every price row of a charge on the global periods; the baggage levy (own periods, asset growth) is left out (CALC-RAB-006).
    expect(rows.some((r) => r.Charge === "Baggage development levy")).toBe(false);
    expect(rows.length).toBe(engine.result(PRICES).rows.filter((p) => p.Charge !== "Baggage development levy").length);
    for (const r of rows) {
      expect(close(d(r["Levelised price"]), d(r["Model price"]))).toBe(true);
      if (r.FY === "FY2032") expect(close(d(r.Deferral))).toBe(true);
    }
    const state = southlakeState();
    const gap = { ...state, settings: { ...state.settings, pricingPeriods: "A: FY2028-FY2029; B: FY2031-FY2032" } };
    expect(run(gap).report.errors[RESIDUAL_RAB]).toMatch(/FY2030 is in no pricing period/);
  });
});
