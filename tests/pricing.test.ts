/** The pricing chain: periods, asset roll-forward, building blocks, prices. */
import { Decimal } from "../src/calc/decimal.js";
import { describe, expect, it } from "vitest";
import type { Column, Table } from "../src/contracts/table.js";
import { assetRollNode, ASSET_ROLL } from "../src/calc/nodes/assetRoll.js";
import { allocatedId } from "../src/calc/nodes/allocation.js";
import { BUILDING_BLOCKS, buildingBlocksNode } from "../src/calc/nodes/buildingBlocks.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { periodClock, periodsNode } from "../src/calc/nodes/periods.js";
import { chargeShares, chargeTilt, PRICES, pricesNode } from "../src/calc/nodes/prices.js";
import { PUBLISHED_CHARGES } from "../src/calc/nodes/publishedCharges.js";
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
  const run = (pricingPeriods: string, cashFlowTiming = "mid-year", rev = 148, exp = 182) =>
    periodsNode.run({ datasets: {}, nodes: {}, settings: { firstFY: 2026, lastFY: 2034, yearEndMonth: 6, pricingPeriods, cashFlowTiming, revenueDaysBeforeYearEnd: rev, expenditureDaysBeforeYearEnd: exp } });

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
    expect(() => run("P1: FY2024-FY2030")).toThrow(/outside the model years/);
    expect(() => run("P1: FY2035-FY2036")).toThrow(/outside the model years/);
    expect(() => run("P1: FY2028-FY2029", "start")).toThrow(/cashFlowTiming/);
    expect(() => run("P1: FY2028-FY2029", "days", 365)).toThrow(/revenueDaysBeforeYearEnd must be from 0 to 364/);
    expect(() => run("P1: FY2028-FY2029", "days", 148, -1)).toThrow(/expenditureDaysBeforeYearEnd must be from 0 to 364/);
  });

  it("times revenue, expenditure, opening and closing by days / 365 from the period's first day, counting leap days (covers CALC-PER-003)", () => {
    // FY2028 runs 2027-07-01 to 2028-06-30 and holds 29 February 2028 (366 days).
    const rows = run("P1: FY2028-FY2030", "days").rows.filter((r) => r.Period === "P1");
    const t = (v: unknown) => d(v).times(365).toDecimalPlaces(20).toString();
    expect(rows.map((r) => [r.FY, t(r["Opening years"]), t(r["Discount years"]), t(r["Expenditure years"]), t(r["Closing years"])])).toEqual([
      ["FY2028", "0", "217", "183", "365"],
      ["FY2029", "366", "582", "548", "730"],
      ["FY2030", "731", "947", "913", "1095"],
    ]);
    // Mid-year and end-year keep their half-year steps; opening and closing fall on year boundaries.
    const mid = run("P1: FY2028-FY2029").rows[3]!;
    expect([mid["Discount years"], mid["Expenditure years"], mid["Opening years"], mid["Closing years"]]).toEqual(["1.5", "1.5", "1", "2"]);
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

  it("carries the gross value in service at the start of each year: cost, capex from the year after commissioning, revaluations (covers CALC-AST-013)", () => {
    const gross = (rows: Table["rows"], asset: string) => rows.filter((r) => r.Asset === asset).map((r) => [r.FY, r["Opening gross"]]);
    const rows = run(assets([{ "Asset ID": "C1", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", Cost: "800", "Opening book value": "0", "Remaining life years": 0, "Disposal date": null }]), capex([
      { Version: "Base", FY: "FY2028", Project: "Overlay", "Class group": "Airfield", "Asset class": "Runway", Pool: "Airfield", Amount: "400", "Commissioning date": "2029-06-30" },
    ]));
    expect(gross(rows, "R1")).toEqual([["FY2028", "300"], ["FY2029", "300"], ["FY2030", "300"]]); // no Cost: opening book value
    expect(gross(rows, "C1")).toEqual([["FY2028", "800"], ["FY2029", "800"], ["FY2030", "800"]]); // fully depreciated, still in service
    expect(gross(rows, "Overlay")).toEqual([["FY2029", "0"], ["FY2030", "400"]]);
    expect(gross(rows, "L1")).toEqual([["FY2028", "1000"], ["FY2029", "1020"], ["FY2030", "1050.6"]]);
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
      const sum = d(r.Opex).plus(d(r.Depreciation)).plus(d(r.Revaluation)).plus(d(r["Return on capital"])).plus(d(r.Tax)).plus(d(r["Other revenue"]));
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
    expect(groups.size).toBe(5 * 9); // Base, Board, High pax, Tilt -2%, Washup; nine charges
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

  it("prices on days before year end so an XIRR over the priced flows equals the WACC (covers CALC-PRC-007)", () => {
    const daysState = { ...state, settings: { ...state.settings, cashFlowTiming: "days" } };
    const days = new Engine(modelNodes(daysState.datasets));
    expect(days.run(daysState).errors).toEqual({});
    const p = parameterLookup(days.result(inputNodeId("parameters")));
    const clock = periodClock(daysState.settings);
    const bb = new Map(days.result(BUILDING_BLOCKS).rows.map((r) => [`${String(r.Version)}|${String(r.FY)}|${String(r["End point"])}`, r]));
    const shares = chargeShares(daysState.datasets.charges!);
    const groups = new Map<string, Table["rows"]>();
    for (const r of days.result(PRICES).rows) {
      const k = `${String(r.Version)}|${String(r.Period)}|${String(r.Charge)}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    expect(groups.size).toBe(5 * 9); // Base, Board, High pax, Tilt -2%, Washup; nine charges
    let differs = 0;
    for (const [k, rows] of groups) {
      const [version, , charge] = k.split("|") as [string, string, string];
      const share = shares.get(charge)!;
      // The template's cash flows: -opening on day 0, revenue on revenue dates, -(capex + opex + tax) on
      // expenditure dates, allocation transfers at year starts, +closing on the period's last day.
      const flows: [Decimal, Decimal][] = [];
      const fyOf = (r: Table["rows"][number]) => Number(String(r.FY).slice(2));
      const period = { name: String(rows[0]!.Period), first: fyOf(rows[0]!), last: fyOf(rows.at(-1)!), declaredLast: fyOf(rows.at(-1)!) };
      rows.forEach((r, i) => {
        const c = clock(period, fyOf(r));
        const t = { "Opening years": c.open, "Discount years": c.rev, "Expenditure years": c.exp, "Closing years": c.close };
        const b = bb.get(`${version}|${String(r.FY)}|${String(r.Recovers)}`);
        const v = (col: string) => (b ? d(b[col]).times(share) : new Decimal(0));
        const prevClose = i === 0 ? new Decimal(0) : (() => { const pb = bb.get(`${version}|${String(rows[i - 1]!.FY)}|${String(r.Recovers)}`); return pb ? d(pb["Closing asset value"]).times(share) : new Decimal(0); })();
        flows.push([v("Opening asset value").minus(prevClose).negated(), d(t["Opening years"])]);
        flows.push([d(r.Revenue).minus(v("Other revenue")), d(t["Discount years"])]);
        const capex = v("Closing asset value").minus(v("Opening asset value")).plus(v("Revaluation")).plus(v("Depreciation"));
        flows.push([capex.plus(v("Opex")).plus(v("Tax")).negated(), d(t["Expenditure years"])]);
        if (i === rows.length - 1) flows.push([v("Closing asset value"), d(t["Closing years"])]);
      });
      const wacc = p.need(version, String(rows[0]!.FY), "WACC");
      const npv = (rate: Decimal) => flows.reduce((s, [a, t]) => s.plus(a.dividedBy(rate.plus(1).pow(t))), new Decimal(0));
      const scale = flows.reduce((s, [a]) => s.plus(a.abs()), new Decimal(0));
      expect(npv(wacc).abs().dividedBy(scale).lt("1e-25"), k).toBe(true);
      // and the IRR found by bisection, as XIRR would, is the WACC (in floating point: a check, not the calculation)
      const f = flows.map(([a, t]) => [a.toNumber(), t.toNumber()] as const);
      const fnpv = (rate: number) => f.reduce((s, [a, t]) => s + a / (1 + rate) ** t, 0);
      let lo = wacc.toNumber() - 0.02, hi = wacc.toNumber() + 0.02;
      const sign = fnpv(lo) > 0;
      for (let n = 0; n < 60; n++) {
        const mid = (lo + hi) / 2;
        if (fnpv(mid) > 0 === sign) lo = mid; else hi = mid;
      }
      expect(Math.abs(lo - wacc.toNumber()), k).toBeLessThan(1e-9);
      const midYear = engine.result(PRICES).rows.find((r) => r.Version === version && r.Charge === charge && r.FY === rows[0]!.FY)!;
      if (!d(midYear.Price).equals(d(rows[0]!.Price))) differs++;
    }
    expect(differs).toBeGreaterThan(0);
  });

  it("with 182 days for revenue and expenditure prices within rounding of the same cash flows at exactly mid-year (covers CALC-PRC-007)", () => {
    const at = (cashFlowTiming: string, rev: number) => {
      const s = { ...state, settings: { ...state.settings, cashFlowTiming, revenueDaysBeforeYearEnd: rev } };
      const e = new Engine(modelNodes(s.datasets));
      e.run(s);
      return e;
    };
    const days = at("days", 182);
    // The same cash-flow form with every year exactly half a year in: periods replaced by whole and half years.
    const half = days.result("periods").rows.map((r) => (r.Period === null ? r : {
      ...r,
      "Discount years": d(r["Year in period"]).minus("0.5").toString(),
      "Expenditure years": d(r["Year in period"]).minus("0.5").toString(),
      "Opening years": d(r["Year in period"]).minus(1).toString(),
      "Closing years": String(r["Year in period"]),
    }));
    const exact = pricesNode.run({
      datasets: { charges: state.datasets.charges! },
      settings: { ...state.settings, priceEscalation: "CPI", cashFlowTiming: "days", revenueDaysBeforeYearEnd: 182 },
      nodes: {
        [BUILDING_BLOCKS]: days.result(BUILDING_BLOCKS),
        charge_volumes: days.result("charge_volumes"),
        periods: { ...days.result("periods"), rows: half },
        [inputNodeId("parameters")]: days.result(inputNodeId("parameters")),
      },
    });
    const got = days.result(PRICES).rows;
    expect(got).toHaveLength(exact.rows.length);
    exact.rows.forEach((r, i) => {
      expect(got[i]!.Charge).toBe(r.Charge);
      if (r.Price === "0") return expect(got[i]!.Price).toBe("0");
      expect(d(got[i]!.Price).dividedBy(d(r.Price)).minus(1).abs().lt("0.0005"), `${String(r.Version)} ${String(r.FY)} ${String(r.Charge)}`).toBe(true);
    });
    // The default stays the building-block form: mid-year Southlake prices are unchanged by the days settings.
    const mid = at("mid-year", 182);
    expect(mid.result(PRICES).rows).toEqual(engine.result(PRICES).rows);
  });

  it("nets other revenue off the requirement before tax, so charges plus other revenue recover the same PV, and none gives today's prices (covers CALC-BB-002)", () => {
    const without = (zero: boolean) => {
      const s = structuredClone(state);
      if (zero) for (const r of s.datasets.other_revenue!.rows) r.Amount = "0";
      else delete s.datasets.other_revenue;
      const e = new Engine(modelNodes(s.datasets));
      expect(e.run(s).errors).toEqual({});
      return e;
    };
    const none = without(false);
    const zero = without(true);
    const rows = engine.result(PRICES).rows;
    // Southlake has other revenue on the terminal and GA end points.
    const oi = (t: Table["rows"]) => t.reduce((s, r) => s.plus(d(r["Other revenue"])), new Decimal(0));
    expect(oi(rows).gt(0)).toBe(true);
    expect(oi(none.result(PRICES).rows).isZero()).toBe(true);
    // Zero other revenue (or none loaded) gives exactly the prices of no other revenue.
    const prices = (t: Table["rows"]) => t.map((r) => [r.Version, r.FY, r.Charge, r.Price, r.Revenue, r["Revenue requirement"]]);
    expect(prices(zero.result(PRICES).rows)).toEqual(prices(none.result(PRICES).rows));
    // Tax is unchanged, and the requirement falls by exactly the other revenue.
    const bb = (e: Engine) => new Map(e.result(BUILDING_BLOCKS).rows.map((r) => [`${String(r.Version)}|${String(r.FY)}|${String(r["End point"])}`, r]));
    const before = bb(none);
    for (const [k, r] of bb(engine)) {
      const b = before.get(k)!;
      expect(r.Tax, k).toBe(b.Tax);
      expect(d(b["Revenue requirement"]).plus(d(r["Other revenue"])).minus(d(r["Revenue requirement"])).abs().lt("1e-20"), k).toBe(true);
    }
    // PV(price x volume) + PV(other revenue) = PV(requirement without other revenue), per charge and period.
    const pv = (t: Table["rows"], col: string) => {
      const out = new Map<string, Decimal>();
      for (const r of t) {
        const k = `${String(r.Version)}|${String(r.Period)}|${String(r.Charge)}`;
        out.set(k, (out.get(k) ?? new Decimal(0)).plus(d(r[col]).times(d(r["Discount factor"]))));
      }
      return out;
    };
    const rev = pv(rows, "Revenue"), other = pv(rows, "Other revenue"), req = pv(none.result(PRICES).rows, "Revenue requirement");
    for (const [k, v] of req) expect(rev.get(k)!.plus(other.get(k)!).minus(v).abs().lt("1e-20"), k).toBe(true);
    const intl = (t: Table["rows"]) => d(t.find((r) => r.Version === "Base" && r.Charge === "International passenger")!.Price);
    expect(intl(rows).lt(intl(none.result(PRICES).rows))).toBe(true);
  });

  it("prices a development levy over its own periods from its first charge year, recovering its requirement over its period (covers CALC-PRC-008)", () => {
    const levy = engine.result(PRICES).rows.filter((r) => r.Version === "Base" && r.Charge === "Baggage development levy");
    expect(levy.map((r) => [r.Period, r.FY, r["Price index"]]).map(([p, fy]) => [p, fy])).toEqual(
      ["FY2027", "FY2028", "FY2029", "FY2030", "FY2031", "FY2032"].map((fy) => ["BDL1", fy]),
    );
    // Nothing is charged before FY2029; from then a price per passenger.
    expect(levy.slice(0, 2).map((r) => [r["Price index"], r.Price, r.Revenue])).toEqual([["0", "0", "0"], ["0", "0", "0"]]);
    expect(levy[2]!["Price index"]).toBe("1");
    expect(d(levy[2]!.Price).gt(0)).toBe(true);
    // PV revenue = PV requirement over the levy's own period, discounted from its start (FY2027).
    expect(levy[0]!["Discount factor"]).toBe(new Decimal(1).dividedBy(new Decimal("1.0742").pow("0.5")).toString());
    const pv = (col: string) => levy.reduce((s, r) => s.plus(d(r[col]).times(d(r["Discount factor"]))), new Decimal(0));
    expect(pv("Revenue").minus(pv("Revenue requirement")).abs().lt("1e-20")).toBe(true);
    expect(pv("Revenue requirement").gt(0)).toBe(true);
    // Other charges keep the global period.
    expect(new Set(engine.result(PRICES).rows.filter((r) => r.Charge !== "Baggage development levy").map((r) => r.Period))).toEqual(new Set(["PSE4"]));
    // Badly written terms are errors naming the charge.
    const bad = (terms: Record<string, string>) => {
      const s = structuredClone(state);
      Object.assign(s.datasets.charges!.rows.find((r) => r.Charge === "Baggage development levy")!, terms);
      const e = new Engine(modelNodes(s.datasets));
      return String(e.run(s).errors[PRICES] ?? "");
    };
    expect(bad({ Periods: "BDL1 FY2027-FY2032" })).toMatch(/"Baggage development levy" Periods: "BDL1 FY2027-FY2032" should look like/);
    expect(bad({ Periods: "BDL1: FY2020-FY2032" })).toMatch(/outside the model years/);
    expect(bad({ "First charge year": "2029/30" })).toMatch(/First charge year "2029\/30" should look like FY2029/);
    expect(bad({ Profile: "Steps" })).toMatch(/Profile must be "Fare index" or "Asset growth"/);
  });

  it("follows the levy's gross asset value x (1 + CPI), stepping when capex lands and never resetting, holding on zero only when asked (covers CALC-PRC-009)", () => {
    const levy = (e: Engine, v = "Base") => e.result(PRICES).rows.filter((r) => r.Version === v && r.Charge === "Baggage development levy");
    const cpi = parameterLookup(engine.result(inputNodeId("parameters")));
    const gross = new Map(engine.result(BUILDING_BLOCKS).rows.filter((r) => r.Version === "Base" && r["End point"] === "Baggage levy").map((r) => [String(r.FY), d(r["Opening gross asset value"])]));
    const ratio = (rows: Table["rows"], i: number) => d(rows[i]!.Price).dividedBy(d(rows[i - 1]!.Price));
    const base = levy(engine);
    // FY2030: no new assets in service, so CPI only; FY2031: stage B (commissioned in FY2030) steps the levy up.
    expect(ratio(base, 3).minus(cpi.need("Base", "FY2030", "CPI").plus(1)).abs().lt("1e-25")).toBe(true);
    const step = gross.get("FY2031")!.dividedBy(gross.get("FY2030")!).times(cpi.need("Base", "FY2031", "CPI").plus(1));
    expect(gross.get("FY2031")!.gt(gross.get("FY2030")!)).toBe(true);
    expect(ratio(base, 4).minus(step).abs().lt("1e-25")).toBe(true);
    // A tilt still applies on top.
    const tilted = levy(engine, "Tilt -2%");
    expect(ratio(tilted, 4).minus(step.times("0.98")).abs().lt("1e-25")).toBe(true);

    const withTerms = (terms: Record<string, string>) => {
      const s = structuredClone(state);
      Object.assign(s.datasets.charges!.rows.find((r) => r.Charge === "Baggage development levy")!, terms);
      const e = new Engine(modelNodes(s.datasets));
      const report = e.run(s);
      return { e, report };
    };
    // Two periods: the index carries on into BDL2 instead of starting again at 1; each period still recovers its requirement.
    const { e: two } = withTerms({ Periods: "BDL1: FY2027-FY2030; BDL2: FY2031-FY2032" });
    const t = levy(two);
    expect(t.map((r) => r.Period)).toEqual(["BDL1", "BDL1", "BDL1", "BDL1", "BDL2", "BDL2"]);
    expect(t.map((r) => r["Price index"])).toEqual(base.map((r) => r["Price index"]));
    expect(t[4]!["Price index"]).not.toBe("1");
    for (const p of ["BDL1", "BDL2"]) {
      const rows = t.filter((r) => r.Period === p);
      const pv = (col: string) => rows.reduce((s, r) => s.plus(d(r[col]).times(d(r["Discount factor"]))), new Decimal(0));
      expect(pv("Revenue").minus(pv("Revenue requirement")).abs().lt("1e-20"), p).toBe(true);
    }
    // Starting in FY2028, before stage A is in service: the zero gross value is held with Hold on zero, an error without.
    const { e: held } = withTerms({ "First charge year": "FY2028" });
    const h = levy(held);
    expect(h[1]!["Price index"]).toBe("1");
    expect(ratio(h, 2).minus(cpi.need("Base", "FY2029", "CPI").plus(1)).abs().lt("1e-25")).toBe(true);
    const { report } = withTerms({ "First charge year": "FY2028", "Hold on zero": "N" });
    expect(String(report.errors[PRICES])).toMatch(/gross asset value, which is zero in FY2028; set Hold on zero/);
    // The fare index (default profile) resets to 1 at each period start instead.
    const { e: fare } = withTerms({ Profile: "", Periods: "BDL1: FY2027-FY2030; BDL2: FY2031-FY2032" });
    expect(levy(fare)[4]!["Price index"]).toBe("1");
  });

  it("charges nothing in a year with no volume (covers CALC-PRC-004)", () => {
    const tp = engine.result(PRICES).rows.find((r) => r.Version === "Base" && r.FY === "FY2031" && r.Charge === "Domestic turboprop passenger")!;
    expect(tp.Volume).toBe("0");
    expect(tp.Revenue).toBe("0");
  });

  /** Southlake with domestic passengers on one weighted unit: a jet passenger counts 1.5 turboprop passengers, both recovering Domestic Jet. */
  const weighted = (jet = "1.5", tp = "1", more: Record<string, string> = {}) => {
    const s = structuredClone(state);
    const rows = s.datasets.charges!.rows;
    Object.assign(rows.find((r) => r.Charge === "Domestic jet passenger")!, { Weight: jet }, more);
    Object.assign(rows.find((r) => r.Charge === "Domestic turboprop passenger")!, { Weight: tp, Recovers: "Domestic Jet" });
    const e = new Engine(modelNodes(s.datasets));
    return { e, report: e.run(s) };
  };

  it("prices weighted charges on one price per weighted unit, keeping the price ratio exactly the weight and recovering the PV requirement (covers CALC-PRC-010)", () => {
    const { e, report: r } = weighted();
    expect(r.errors).toEqual({});
    const rows = e.result(PRICES).rows;
    const bb = new Map(e.result(BUILDING_BLOCKS).rows.map((x) => [`${String(x.Version)}|${String(x.FY)}|${String(x["End point"])}`, d(x["Revenue requirement"])]));
    for (const version of ["Base", "High pax", "Tilt -2%"]) {
      const jet = rows.filter((x) => x.Version === version && x.Charge === "Domestic jet passenger");
      const tp = rows.filter((x) => x.Version === version && x.Charge === "Domestic turboprop passenger");
      expect(jet.length).toBe(5);
      jet.forEach((j, i) => expect(d(j.Price).equals(d(tp[i]!.Price).times("1.5")), `${version} ${String(j.FY)}`).toBe(true));
      // The group recovers the PV of Domestic Jet's requirement; members' requirement rows add up to it.
      const pv = (col: string) => [...jet, ...tp].reduce((s, x) => s.plus(d(x[col]).times(d(x["Discount factor"]))), new Decimal(0));
      const pvReq = jet.reduce((s, x) => s.plus(bb.get(`${version}|${String(x.FY)}|Domestic Jet`)!.times(d(x["Discount factor"]))), new Decimal(0));
      expect(pv("Revenue").minus(pvReq).abs().lt("1e-20"), version).toBe(true);
      expect(pv("Revenue requirement").minus(pvReq).abs().lt("1e-20"), version).toBe(true);
    }
    // In FY2031 turboprops carry no passengers but still keep the ratio.
    expect(rows.find((x) => x.Version === "Base" && x.FY === "FY2031" && x.Charge === "Domestic turboprop passenger")!.Volume).toBe("0");
    // A weight of 1 on both gives one common price; bad weights, mixed shares and different terms are errors.
    const same = weighted("1", "1").e.result(PRICES).rows.filter((x) => x.Version === "Base" && x.FY === "FY2029" && String(x.Charge).startsWith("Domestic"));
    expect(same[0]!.Price).toBe(same[1]!.Price);
    expect(String(weighted("-2").report.errors[PRICES])).toMatch(/"Domestic jet passenger" Weight must be a number above 0/);
    expect(String(weighted("1.5", "1", { Share: "1" }).report.errors[PRICES])).toMatch(/need a Share on every one or on none/);
    expect(String(weighted("1.5", "1", { "First charge year": "FY2029" }).report.errors[PRICES])).toMatch(/need the same Basis, Periods, First charge year/);
  });

  it("leaves an end point that no charge recovers unpriced: in the building blocks, absent from prices and published charges (covers CALC-PRC-011)", () => {
    const ends = new Set(engine.result(BUILDING_BLOCKS).rows.map((r) => r["End point"]));
    expect(ends.has("Commercial")).toBe(true);
    expect(engine.result(PRICES).rows.some((r) => r.Recovers === "Commercial")).toBe(false);
    // Recovering Domestic Turboprop from the weighted jet group leaves it a sink too, without error.
    const { e, report: r } = weighted();
    expect(r.errors).toEqual({});
    expect(e.result(PRICES).rows.some((x) => x.Recovers === "Domestic Turboprop" || x.Recovers === "Commercial")).toBe(false);
    expect(e.result(PUBLISHED_CHARGES).rows.length).toBe(engine.result(PUBLISHED_CHARGES).rows.length);
  });

  it("assembles each published charge as the sum of its component prices, per version and year (covers CALC-PUB-001)", () => {
    const pub = engine.result(PUBLISHED_CHARGES).rows;
    const price = new Map(engine.result(PRICES).rows.map((r) => [`${String(r.Version)}|${String(r.FY)}|${String(r.Charge)}`, d(r.Price)]));
    expect(new Set(pub.map((r) => r["Published charge"]))).toEqual(new Set(["Domestic jet passenger charge", "Domestic turboprop passenger charge", "International passenger charge"]));
    for (const r of pub) {
      const parts = String(r.Components).split(" + ");
      const sum = parts.reduce((s, c) => s.plus(price.get(`${String(r.Version)}|${String(r.FY)}|${c}`) ?? 0), new Decimal(0));
      expect(d(r.Price).equals(sum), `${String(r["Published charge"])} ${String(r.FY)}`).toBe(true);
    }
    const jet = pub.find((r) => r.Version === "Base" && r.FY === "FY2030" && r["Published charge"] === "Domestic jet passenger charge")!;
    expect(jet.Components).toBe("Baggage development levy + Domestic jet passenger");
    expect(d(jet.Price).gt(price.get("Base|FY2030|Domestic jet passenger")!)).toBe(true);
    // FY2027 is in the levy's period only: the levy (0 before its first charge year) alone.
    expect(pub.find((r) => r.Version === "Base" && r.FY === "FY2027" && r["Published charge"] === "International passenger charge")!.Price).toBe("0");
  });

  it("rejects a published charge built from an unknown charge, a charge listed twice, or charges on different bases (covers CALC-PUB-002)", () => {
    const run = (rows: Record<string, string>[]) => {
      const s = structuredClone(state);
      s.datasets.published_charges = { ...s.datasets.published_charges!, rows };
      const e = new Engine(modelNodes(s.datasets));
      return String(e.run(s).errors[PUBLISHED_CHARGES] ?? "");
    };
    expect(run([{ "Published charge": "P", Charge: "Nope" }])).toMatch(/"P" includes "Nope", which is not a priced charge/);
    expect(run([{ "Published charge": "P", Charge: "International passenger" }, { "Published charge": "P", Charge: "International passenger" }])).toMatch(/lists "International passenger" twice/);
    expect(run([{ "Published charge": "P", Charge: "International passenger" }, { "Published charge": "P", Charge: "Landing under 30t" }])).toMatch(/different bases \(MCTOW, Passengers\)/);
  });
});

describe("charge shares", () => {
  it("requires shares to add to 1 when several charges recover one end point (covers CALC-PRC-001)", () => {
    const charges = (rows: Record<string, string | null>[]) => table("charges", rows);
    expect(chargeShares(charges([{ Charge: "A", Recovers: "X", Share: null }])).get("A")!.toString()).toBe("1");
    expect(() => chargeShares(charges([{ Charge: "A", Recovers: "X", Share: null }, { Charge: "B", Recovers: "X", Share: null }]))).toThrow(/each needs a Share/);
    expect(() => chargeShares(charges([{ Charge: "A", Recovers: "X", Share: "0.5" }, { Charge: "B", Recovers: "X", Share: "0.4" }]))).toThrow(/add to 0.9, not 1/);
    // One weighted group alone may leave its shares blank (covers CALC-PRC-010).
    const g = chargeShares(charges([{ Charge: "A", Recovers: "X", Share: null, Weight: "2" }, { Charge: "B", Recovers: "X", Share: null, Weight: "1" }]));
    expect([g.get("A")!.toString(), g.get("B")!.toString()]).toEqual(["1", "1"]);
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
        settings: { priceEscalation: "CPI", cashFlowTiming: "mid-year", firstFY: 2026, lastFY: 2032, yearEndMonth: 6, revenueDaysBeforeYearEnd: 148, expenditureDaysBeforeYearEnd: 182 },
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
