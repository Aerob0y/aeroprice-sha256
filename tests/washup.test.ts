/** Capex commissioning timing wash-up carried to the next period (spec CALC-WASH; chart C14 later). */
import { describe, expect, it } from "vitest";
import { Decimal } from "../src/calc/decimal.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { PRICES } from "../src/calc/nodes/prices.js";
import { ALL_MOVED, projectMoves, WASHUP, washUp } from "../src/calc/nodes/washup.js";
import { modelNodes } from "../src/calc/registry.js";
import type { NodeInputs } from "../src/contracts/node.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

const d = (v: unknown) => new Decimal(String(v));
const ONE = new Decimal(1);
const close = (a: Decimal, b: Decimal | string | number = 0, tol = "1e-18") => a.minus(b).abs().lte(tol);
const STAGE1 = "1.1.01 Terminal expansion stage 1";
const STAGE2 = "1.1.02 Terminal expansion stage 2";
const RESEAL = "2.1.01 Runway reseal";

/** Southlake plus children of Base that move projects (Base cost kept): project -> new commissioning date. */
function movedState(versions: Record<string, Record<string, string>>): ModelState {
  const state = southlakeState();
  const v = state.datasets.versions!;
  const template = v.rows.find((r) => r.Version === "High pax")!;
  const capex = state.datasets.capex!;
  for (const [name, moves] of Object.entries(versions)) {
    v.rows.push({ ...template, Version: name, Parent: "Base" });
    for (const r of capex.rows.filter((x) => x.Version === "Base" && moves[String(x.Project)])) capex.rows.push({ ...r, Version: name, "Commissioning date": moves[String(r.Project)]! });
  }
  return state;
}

function run(state: ModelState) {
  const nodes = modelNodes(state.datasets);
  const engine = new Engine(nodes);
  const report = engine.run(state);
  return { nodes, engine, report };
}

/** The inputs the washup node was given, to call washUp with other pairs or settings. */
function inputsOf(state: ModelState, engine: Engine, nodes: ReturnType<typeof modelNodes>, settings: Record<string, string | number> = {}): NodeInputs {
  const node = nodes.find((n) => n.id === WASHUP)!;
  return {
    datasets: Object.fromEntries(node.reads.datasets.map((k) => [k, state.datasets[k]!])),
    settings: { ...Object.fromEntries(node.reads.settings.map((k) => [k, state.settings[k]!])), ...settings },
    nodes: Object.fromEntries(node.reads.nodes.map((k) => [k, engine.result(k)])),
  };
}

const sum = (rows: Table["rows"], col = "Carried to next period") => rows.reduce((s, r) => s.plus(d(r[col])), new Decimal(0));

const state = movedState({
  Late: { [STAGE2]: "2032-06-30" },
  "Two moves": { [STAGE2]: "2032-06-30", [STAGE1]: "2028-06-30" },
  "Reseal late": { [RESEAL]: "2029-06-30" },
});
const { nodes, engine, report } = run(state);
const rows = engine.result(WASHUP).rows;
const prices = engine.result(PRICES).rows;
const of = (version: string, attribution = "Together", project = ALL_MOVED, t: Table["rows"] = rows) => t.filter((r) => r.Version === version && r.Attribution === attribution && r.Project === project);
const wacc = d("0.0742"); // Base WACC, every year

describe("wash-up on Southlake", () => {
  it("compares each priced version with its comparison base and finds the qualifying moves (covers CALC-WASH-001)", () => {
    expect(report.errors).toEqual({});
    const pairs = [...new Set(rows.map((r) => `${String(r.Version)} vs ${String(r["Base version"])}`))].sort();
    expect(pairs).toEqual(["Board vs Base", "High pax vs Base", "Late vs Base", "Reseal late vs Base", "Tilt -2% vs Base", "Two moves vs Base", "Washup vs Board"]);
    const capex = engine.result(inputNodeId("capex"));
    const moves = projectMoves(capex, "Board", "Washup", state.settings);
    expect(moves).toEqual([{ project: STAGE2, pricedYear: 2031, outturnYear: 2032, move: 1, amount: d(29000), status: "Washed up" }]);
    // Sustaining is excluded by group; a threshold above the project's cost or a larger minimum move leaves it out.
    expect(projectMoves(capex, "Base", "Reseal late", state.settings).map((m) => m.status)).toEqual(["Excluded group"]);
    expect(projectMoves(capex, "Board", "Washup", { ...state.settings, washupThreshold: 30000 })[0]!.status).toBe("Below threshold");
    expect(projectMoves(capex, "Board", "Washup", { ...state.settings, washupMinimumMove: 2 })[0]!.status).toBe("Move too small");
    expect(projectMoves(capex, "Base", "Reseal late", { ...state.settings, washupExcludedGroups: "" })[0]!.status).toBe("Washed up");
    expect(sum(of("Reseal late")).isZero()).toBe(true);
    expect(rows.filter((r) => r.Version === "Reseal late" && r.Attribution === "One at a time")).toEqual([]);
  });

  it("re-runs the priced version with only the timing moved: cost, volumes and opex unchanged (covers CALC-WASH-002)", () => {
    // "Late" is Base with stage 2 a year later: its own prices are exactly the washed-up re-run of Base.
    for (const r of of("Late")) {
      const late = prices.find((p) => p.Version === "Late" && p.FY === r.FY && p.Charge === r.Charge)!;
      const base = prices.find((p) => p.Version === "Base" && p.FY === r.FY && p.Charge === r.Charge)!;
      expect(close(d(r["Washed-up revenue"]), d(late.Revenue))).toBe(true);
      expect(d(r["Priced revenue"]).equals(d(base.Revenue))).toBe(true);
    }
    // Washup (Board's higher cost, stage 2 a year later) washed up against Base keeps Base's cost: the same as Late.
    const vsBase = washUp(inputsOf(state, engine, nodes), [["Washup", "Base"]], false).rows;
    expect(of("Washup", "Together", ALL_MOVED, vsBase).map((r) => r["Carried to next period"])).toEqual(of("Late").map((r) => r["Carried to next period"]));
    // Against Board (the priced version on Southlake) the cost is Board's, so the amount differs.
    expect(sum(of("Washup")).equals(sum(of("Late")))).toBe(false);
  });

  it("carries each year's difference to the next period's start from mid-year at the WACC, positive = refund when commissioning is later (covers CALC-WASH-003)", () => {
    const together = of("Washup");
    expect(together.length).toBe(prices.filter((p) => p.Version === "Board").length); // every priced year and charge of the base, the levy over its own period too
    for (const r of together) {
      const fy = Number(String(r.FY).slice(2));
      // Board (the priced version) has WACC 0.0715 every year: (1 + r)^0.5 x (1 + r)^(years left in the period).
      expect(close(d(r["Carry factor"]), ONE.plus(d("0.0715")).pow(new Decimal(2032 - fy).plus("0.5")), "1e-30")).toBe(true);
      expect(close(d(r["Carried to next period"]), d(r.Difference).times(d(r["Carry factor"])))).toBe(true);
      expect(r["Due from"]).toBe("FY2033");
      expect(close(d(r.Difference), d(r["Priced revenue"]).minus(d(r["Washed-up revenue"])))).toBe(true);
    }
    const total = sum(together);
    expect(total.gt(0)).toBe(true);
    expect(together.filter((r) => !d(r["Carried to next period"]).isZero()).every((r) => r.Direction === "Refund")).toBe(true);
    // The other way round (priced on the later date, commissioned earlier) recovers.
    const reverse = washUp(inputsOf(state, engine, nodes), [["Base", "Late"]], false).rows;
    expect(sum(of("Base", "Together", ALL_MOVED, reverse)).lt(0)).toBe(true);
    expect(of("Base", "Together", ALL_MOVED, reverse).filter((r) => !d(r["Carried to next period"]).isZero()).every((r) => r.Direction === "Recover")).toBe(true);
    // With one WACC (Base) the factor is (1 + r)^(FY2032 - fy + 0.5).
    for (const r of of("Late")) {
      const fy = Number(String(r.FY).slice(2));
      expect(close(d(r["Carry factor"]), ONE.plus(wacc).pow(new Decimal(2032 - fy).plus("0.5")), "1e-30")).toBe(true);
    }
  });

  it("gives zero for a version with the same commissioning years (covers CALC-WASH-004)", () => {
    for (const v of ["Board", "High pax", "Tilt -2%"]) {
      const t = of(v);
      expect(t.length).toBe(prices.filter((p) => p.Version === "Board").length);
      expect(t.every((r) => d(r["Carried to next period"]).isZero() && r.Direction === "None")).toBe(true);
      expect(rows.filter((r) => r.Version === v && r.Attribution === "One at a time")).toEqual([]);
    }
    const self = washUp(inputsOf(state, engine, nodes), [["Base", "Base"]], false).rows;
    expect(self.every((r) => d(r["Carried to next period"]).isZero())).toBe(true);
  });

  it("attributes by project, all moved together and one at a time, one bar per project for chart C14 (covers CALC-WASH-005)", () => {
    const projects = [...new Set(rows.filter((r) => r.Version === "Two moves" && r.Attribution === "One at a time").map((r) => r.Project))].sort();
    expect(projects).toEqual([STAGE1, STAGE2]);
    const stage1 = of("Two moves", "One at a time", STAGE1);
    const stage2 = of("Two moves", "One at a time", STAGE2);
    expect(stage1[0]!.Move).toBe(-1);
    expect(stage1[0]!["Priced year"]).toBe("FY2029");
    expect(stage1[0]!["Outturn year"]).toBe("FY2028");
    expect(sum(stage1).lt(0)).toBe(true); // earlier: recover
    expect(sum(stage2).gt(0)).toBe(true); // later: refund
    // Stage 2 alone is the Late wash-up; together is the re-run with both moved, i.e. Two moves' own prices.
    expect(stage2.map((r) => r["Carried to next period"])).toEqual(of("Late").map((r) => r["Carried to next period"]));
    for (const r of of("Two moves")) {
      const own = prices.find((p) => p.Version === "Two moves" && p.FY === r.FY && p.Charge === r.Charge)!;
      expect(close(d(r["Washed-up revenue"]), d(own.Revenue))).toBe(true);
    }
    // With one project, one at a time equals together.
    expect(of("Washup", "One at a time", STAGE2).map((r) => r["Carried to next period"])).toEqual(of("Washup").map((r) => r["Carried to next period"]));
  });
});
