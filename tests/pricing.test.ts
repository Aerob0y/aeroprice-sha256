/** The pricing chain: periods, asset roll-forward, building blocks, prices. */
import { Decimal } from "../src/calc/decimal.js";
import { describe, expect, it } from "vitest";
import type { Column, Table } from "../src/contracts/table.js";
import { assetRollNode, ASSET_ROLL } from "../src/calc/nodes/assetRoll.js";
import { allocatedId } from "../src/calc/nodes/allocation.js";
import { BUILDING_BLOCKS, buildingBlocksNode } from "../src/calc/nodes/buildingBlocks.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { periodsNode } from "../src/calc/nodes/periods.js";
import { chargeShares, chargeTilt, PRICES, pricesNode } from "../src/calc/nodes/prices.js";
import { parameterLookup } from "../src/calc/parameters.js";
import { modelNodes } from "../src/calc/registry.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

/** A table from rows; every column a string dimension except the named facts. */
function table(name: string, rows: Record<string, string | number | null>[], facts: string[] = []): Table {
  const names = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const columns: Column[] = names.map((n) => (facts.includes(n) ? { name: n, role: "fact", type: "decimal" } : { name: n, role: "dimension", type: "string" }));
  return { name, columns, rows };
}
const d = (v: unknown) => new Decimal(String(v));

const params = (extra: Record<string, string | number | null>[] = []) =>
  table("p", [
    { Version: "Base", FY: "All years", Parameter: "WACC", Value: "0.08" },
    { Version: "Base", FY: "FY2028", Parameter: "CPI", Value: "0.02" },
    { Version: "Base", FY: "FY2029", Parameter: "CPI", Value: "0.03" },
    { Version: "Base", FY: "FY2030", Parameter: "CPI", Value: "0.04" },
    ...extra,
  ], ["Value"]);

describe("parameters", () => {
  it("takes a year's dated value before the undated one, and prices only versions with a WACC (covers CALC-PAR-001)", () => {
    const p = parameterLookup(params([{ Version: "Base", FY: "FY2029", Parameter: "WACC", Value: "0.09" }, { Version: "Actuals", FY: "All years", Parameter: "CPI", Value: "0.01" }]));
    expect(p.versions).toEqual(["Base"]);
    expect(p.need("Base", "FY2028", "WACC").toString()).toBe("0.08");
    expect(p.need("Base", "FY2029", "WACC").toString()).toBe("0.09");
    expect(() => p.need("Base", "FY2028", "Tax rate")).toThrow(/no Tax rate for Base, FY2028/);
  });
});

describe("periods", () => {
  const run = (pricingPeriods: string, cashFlowTiming = "mid-year") => periodsNode.run({ datasets: {}, nodes: {}, settings: { firstFY: 2026, lastFY: 2034, pricingPeriods, cashFlowTiming } });

  it("names each year's pricing period, its year in the period and its discount timing (covers CALC-PER-001)", () => {
    const rows = run("P1: FY2028-FY2029; P2: FY2030-FY2034").rows;
    expect(rows.map((r) => [r.FY, r.Period, r["Year in period"], r["Discount years"]]).slice(0, 5)).toEqual([
      ["FY2026", null, null, null],
      ["FY2027", null, null, null],
      ["FY2028", "P1", 1, "0.5"],
      ["FY2029", "P1", 2, "1.5"],
      ["FY2030", "P2", 1, "0.5"],
    ]);
    expect(run("P1: FY2028-FY2029", "end-year").rows[3]!["Discount years"]).toBe("2");
  });

  it("rejects a badly written, overlapping or out-of-range period, or unknown timing (covers CALC-PER-002)", () => {
    expect(() => run("P1 FY2028-FY2029")).toThrow(/should look like/);
    expect(() => run("P1: FY2028-FY2030; P2: FY2030-FY2032")).toThrow(/P2 overlaps P1/);
    expect(() => run("P1: FY2028-FY2040")).toThrow(/outside the model years/);
    expect(() => run("P1: FY2028-FY2029", "start")).toThrow(/cashFlowTiming/);
  });
});

describe("asset roll-forward", () => {
  const classes = table("c", [
    { "Class group": "Airfield", "Asset class": "Runway", "Life years": 4, Method: "Straight line", Revalued: "N" },
    { "Class group": "Land", "Asset class": "Land", "Life years": null, Method: "None", Revalued: "Y" },
  ], ["Life years"]);
  const assets = (extra: Record<string, string | number | null>[] = []) =>
    table("a", [
      { "Asset ID": "R1", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", "Opening book value": "300", "Remaining life years": 3, "Disposal date": null },
      { "Asset ID": "L1", "Class group": "Land", "Asset class": "Land", Pool: "Airfield", "Opening book value": "1000", "Remaining life years": null, "Disposal date": null },
      ...extra,
    ], ["Opening book value", "Remaining life years"]);
  const capex = (rows: Record<string, string | number | null>[]) => table("x", rows, ["Amount"]);
  const run = (a = assets(), x = capex([])) =>
    assetRollNode.run({
      datasets: {},
      settings: { firstFY: 2028, lastFY: 2030, yearEndMonth: 6, firstYearDepreciation: "next-year" },
      nodes: { [inputNodeId("assets")]: a, [inputNodeId("asset_classes")]: classes, [inputNodeId("capex")]: x, [inputNodeId("parameters")]: params() },
    }).rows;
  const line = (rows: Table["rows"], asset: string) => rows.filter((r) => r.Asset === asset).map((r) => [r.FY, r.Opening, r.Additions, r.Revaluation, r.Depreciation, r.Disposals, r.Closing]);

  it("depreciates existing assets straight line over their remaining life (covers CALC-AST-001)", () => {
    expect(line(run(), "R1")).toEqual([
      ["FY2028", "300", "0", "0", "100", "0", "200"],
      ["FY2029", "200", "0", "0", "100", "0", "100"],
      ["FY2030", "100", "0", "0", "100", "0", "0"],
    ]);
  });

  it("adds capex in its commissioning year and depreciates it from the next year over the class life (covers CALC-AST-002)", () => {
    const rows = run(assets(), capex([
      { Version: "Base", FY: "FY2027", Project: "Overlay", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", Amount: "300", "Commissioning date": "2028-06-30" },
      { Version: "Base", FY: "FY2028", Project: "Overlay", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", Amount: "100", "Commissioning date": "2028-06-30" },
    ]));
    expect(line(rows, "Overlay")).toEqual([
      ["FY2028", "0", "400", "0", "0", "0", "400"],
      ["FY2029", "400", "0", "0", "100", "0", "300"],
      ["FY2030", "300", "0", "0", "100", "0", "200"],
    ]);
    expect(() => run(assets(), capex([{ Version: "Base", FY: "FY2028", Project: "P", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", Amount: "1", "Commissioning date": null }]))).toThrow(/no commissioning date/);
    expect(() => run(assets(), capex([{ Version: "Base", FY: "FY2028", Project: "P", "Class group": "X", "Asset class": "Y", Pool: "Airfield", Amount: "1", "Commissioning date": "2029-06-30" }]))).toThrow(/not in asset_classes/);
  });

  it("indexes revalued classes by CPI on the opening value and does not depreciate method None (covers CALC-AST-003)", () => {
    expect(line(run(), "L1")).toEqual([
      ["FY2028", "1000", "0", "20", "0", "0", "1020"],
      ["FY2029", "1020", "0", "30.6", "0", "0", "1050.6"],
      ["FY2030", "1050.6", "0", "42.024", "0", "0", "1092.624"],
    ]);
  });

  it("removes a disposed asset at its remaining value at the end of its disposal year, and closing ties out (covers CALC-AST-004)", () => {
    const rows = run(assets([{ "Asset ID": "D1", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", "Opening book value": "90", "Remaining life years": 3, "Disposal date": "2029-03-31" }]));
    expect(line(rows, "D1")).toEqual([
      ["FY2028", "90", "0", "0", "30", "0", "60"],
      ["FY2029", "60", "0", "0", "30", "30", "0"],
    ]);
    for (const r of rows) expect(d(r.Opening).plus(d(r.Additions)).plus(d(r.Revaluation)).minus(d(r.Depreciation)).minus(d(r.Disposals)).equals(d(r.Closing))).toBe(true);
  });
});

describe("building blocks and prices on Southlake", () => {
  const state = southlakeState();
  const engine = new Engine(modelNodes(state.datasets));
  const report = engine.run(state);

  it("runs the whole chain without errors", () => {
    expect(report.errors).toEqual({});
    expect(engine.has(PRICES)).toBe(true);
  });

  it("spreads asset values along the allocation routes with totals unchanged (covers CALC-ALLOC-005)", () => {
    const total = (t: Table, col: string) => t.rows.reduce((s, r) => s.plus(d(r[col])), new Decimal(0));
    for (const col of ["Opening", "Depreciation", "Closing"]) expect(total(engine.result(allocatedId(ASSET_ROLL)), col).minus(total(engine.result(ASSET_ROLL), col)).abs().lt("1e-20")).toBe(true);
  });

  it("builds the revenue requirement from opex, depreciation, revaluation, return on capital and tax (covers CALC-BB-001)", () => {
    for (const r of engine.result(BUILDING_BLOCKS).rows) {
      const sum = d(r.Opex).plus(d(r.Depreciation)).plus(d(r.Revaluation)).plus(d(r["Return on capital"])).plus(d(r.Tax));
      expect(sum.minus(d(r["Revenue requirement"])).abs().lt("1e-20")).toBe(true);
    }
    const r = engine.result(BUILDING_BLOCKS).rows.find((x) => x.Version === "Base" && x.FY === "FY2028" && x["End point"] === "International")!;
    const roc = d("0.0742").times(d(r["Opening asset value"]));
    expect(d(r["Return on capital"]).minus(roc).abs().lt("1e-20")).toBe(true);
    const interest = d("0.41").times("0.058").times(d(r["Opening asset value"]));
    const tax = d("0.28").dividedBy("0.72").times(roc.plus(d(r.Revaluation)).minus(interest));
    expect(d(r.Tax).minus(tax).abs().lt("1e-20")).toBe(true);
  });

  it("sets prices so the present value of revenue equals that of the requirement, per charge and period (covers CALC-PRC-002)", () => {
    const groups = new Map<string, { rev: Decimal; req: Decimal }>();
    for (const r of engine.result(PRICES).rows) {
      const k = `${String(r.Version)}|${String(r.Period)}|${String(r.Charge)}`;
      const g = groups.get(k) ?? { rev: new Decimal(0), req: new Decimal(0) };
      g.rev = g.rev.plus(d(r.Revenue).times(d(r["Discount factor"])));
      g.req = g.req.plus(d(r["Revenue requirement"]).times(d(r["Discount factor"])));
      groups.set(k, g);
    }
    expect(groups.size).toBe(5 * 8); // Base, Board, High pax, Tilt -2%, Washup; eight charges
    for (const [k, g] of groups) expect(g.rev.minus(g.req).abs().lt("1e-20"), k).toBe(true);
  });

  it("escalates prices by CPI each year, or holds them flat (covers CALC-PRC-003)", () => {
    const intl = (e: Engine) => e.result(PRICES).rows.filter((r) => r.Version === "Base" && r.Charge === "International passenger").map((r) => d(r.Price));
    const cpi = intl(engine);
    expect(cpi[1]!.dividedBy(cpi[0]!).minus("1.021").abs().lt("1e-25")).toBe(true);
    const flatState = { ...state, settings: { ...state.settings, priceEscalation: "Flat" } };
    const flat = new Engine(modelNodes(flatState.datasets));
    flat.run(flatState);
    const f = intl(flat);
    expect(f.every((p) => p.equals(f[0]!))).toBe(true);
  });

  it("tilts each year's price by (1 + CPI) x (1 + tilt), keeps PV revenue = PV requirement, and gives the untilted prices at zero tilt (covers CALC-PRC-006)", () => {
    const rows = engine.result(PRICES).rows;
    const path = (e: Table["rows"], v: string, charge: string) => e.filter((r) => r.Version === v && r.Charge === charge);
    const cpi = parameterLookup(engine.result(inputNodeId("parameters")));
    for (const charge of ["International passenger", "Landing 30t and over", "Helicopter landing"]) {
      const tilted = path(rows, "Tilt -2%", charge);
      expect(tilted).toHaveLength(5);
      // (c) the year-to-year price ratio is (1 + CPI)(1 + tilt)
      for (let i = 1; i < tilted.length; i++) {
        const want = new Decimal(1).plus(cpi.need("Tilt -2%", String(tilted[i]!.FY), "CPI")).times("0.98");
        expect(d(tilted[i]!.Price).dividedBy(d(tilted[i - 1]!.Price)).minus(want).abs().lt("1e-25"), charge).toBe(true);
        expect(tilted[i]!.Tilt).toBe("-0.02");
      }
      // (b) PV revenue = PV requirement with the tilt on; the tilted path starts higher than Base and ends lower
      const pv = (col: string) => tilted.reduce((s, r) => s.plus(d(r[col]).times(d(r["Discount factor"]))), new Decimal(0));
      expect(pv("Revenue").minus(pv("Revenue requirement")).abs().lt("1e-20"), charge).toBe(true);
      const base = path(rows, "Base", charge);
      expect(d(tilted[0]!.Price).gt(d(base[0]!.Price))).toBe(true);
      expect(d(tilted.at(-1)!.Price).lt(d(base.at(-1)!.Price))).toBe(true);
    }
    // (a) an explicit zero tilt gives exactly the prices of no tilt
    const zeroState = structuredClone(state);
    const p = zeroState.datasets.parameters!;
    const wacc = p.rows.find((r) => r.Version === "Base" && r.Parameter === "WACC")!;
    p.rows.push({ ...wacc, Parameter: "Tilt", Value: "0" });
    const zero = new Engine(modelNodes(zeroState.datasets));
    zero.run(zeroState);
    const prices = (t: Table["rows"]) => t.filter((r) => r.Version === "Base").map((r) => [r.FY, r.Charge, r.Price, r.Revenue, r.Tilt]);
    expect(prices(zero.result(PRICES).rows)).toEqual(prices(rows));
    expect(rows.filter((r) => r.Version === "Base").every((r) => r.Tilt === "0")).toBe(true);
    // with Flat escalation the ratio is (1 + tilt) alone
    const flatState = { ...state, settings: { ...state.settings, priceEscalation: "Flat" } };
    const flat = new Engine(modelNodes(flatState.datasets));
    flat.run(flatState);
    const f = path(flat.result(PRICES).rows, "Tilt -2%", "International passenger").map((r) => d(r.Price));
    expect(f[1]!.dividedBy(f[0]!).minus("0.98").abs().lt("1e-25")).toBe(true);
  });

  it("charges nothing in a year with no volume (covers CALC-PRC-004)", () => {
    const tp = engine.result(PRICES).rows.find((r) => r.Version === "Base" && r.FY === "FY2031" && r.Charge === "Domestic turboprop passenger")!;
    expect(tp.Volume).toBe("0");
    expect(tp.Revenue).toBe("0");
  });
});

describe("charge shares", () => {
  it("requires shares to add to 1 when several charges recover one end point (covers CALC-PRC-001)", () => {
    const charges = (rows: Record<string, string | null>[]) => table("charges", rows);
    expect(chargeShares(charges([{ Charge: "A", Recovers: "X", Share: null }])).get("A")!.toString()).toBe("1");
    expect(() => chargeShares(charges([{ Charge: "A", Recovers: "X", Share: null }, { Charge: "B", Recovers: "X", Share: null }]))).toThrow(/each needs a Share/);
    expect(() => chargeShares(charges([{ Charge: "A", Recovers: "X", Share: "0.5" }, { Charge: "B", Recovers: "X", Share: "0.4" }]))).toThrow(/add to 0.9, not 1/);
  });

  it("takes a charge's own tilt, then the all-charge tilt, then 0, dated before undated (covers CALC-PRC-005)", () => {
    const p = parameterLookup(params([
      { Version: "Base", FY: "All years", Parameter: "Tilt", Value: "-0.02" },
      { Version: "Base", FY: "All years", Parameter: "Tilt: A", Value: "-0.01" },
      { Version: "Base", FY: "FY2030", Parameter: "Tilt: A", Value: "0.01" },
      { Version: "Other", FY: "All years", Parameter: "WACC", Value: "0.08" },
    ]));
    expect(chargeTilt(p, "Base", "FY2029", "A").toString()).toBe("-0.01");
    expect(chargeTilt(p, "Base", "FY2030", "A").toString()).toBe("0.01");
    expect(chargeTilt(p, "Base", "FY2029", "B").toString()).toBe("-0.02");
    expect(chargeTilt(p, "Other", "FY2029", "A").toString()).toBe("0");
  });

  it("stops if a charge has costs to recover but no volume in the whole period (covers CALC-PRC-004)", () => {
    const run = () =>
      pricesNode.run({
        datasets: { charges: table("charges", [{ Charge: "A", Recovers: "X", Basis: "Passengers", Share: null }]) },
        settings: { priceEscalation: "CPI" },
        nodes: {
          [BUILDING_BLOCKS]: table("bb", [{ Version: "Base", FY: "FY2028", "End point": "X", "Revenue requirement": "10" }], ["Revenue requirement"]),
          charge_volumes: table("cv", [], ["Volume"]),
          periods: table("per", [{ FY: "FY2028", Period: "P1", "Year in period": 1, "Discount years": "0.5" }], ["Year in period", "Discount years"]),
          [inputNodeId("parameters")]: params(),
        },
      });
    expect(run).toThrow(/costs to recover in P1 \(Base\) but no volume/);
  });
});
