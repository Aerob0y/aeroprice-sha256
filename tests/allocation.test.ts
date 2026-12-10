import { describe, expect, it } from "vitest";
import { modelNodes } from "../src/calc/registry.js";
import { ALLOCATION, allocatedId } from "../src/calc/nodes/allocation.js";
import { CHARGE_VOLUMES } from "../src/calc/nodes/chargeVolumes.js";
import { Engine } from "../src/engine/engine.js";
import Decimal from "decimal.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { southlakeState } from "./southlake.js";

function runState(state: ModelState) {
  const engine = new Engine(modelNodes(state.datasets));
  return { engine, report: engine.run(state) };
}

const allocators = (rows: Array<[string | null, string, string, string]>): Table => ({
  name: "allocators",
  columns: [
    { name: "Date", role: "date", type: "date" },
    { name: "From", role: "dimension", type: "string" },
    { name: "To", role: "dimension", type: "string" },
    { name: "Share", role: "fact", type: "decimal" },
  ],
  rows: rows.map(([Date, From, To, Share]) => ({ Date, From, To, Share })),
});
const settings = { firstFY: 2028, lastFY: 2029, yearEndMonth: 6 };

describe("allocation", () => {
  it("follows chains of any depth and multiplies the shares along each route (covers CALC-ALLOC-001)", () => {
    const { engine, report } = runState({
      datasets: { allocators: allocators([[null, "Airfield", "Scheduled", "0.9"], [null, "Airfield", "GA", "0.1"], [null, "GA", "Fixed wing", "0.6"], [null, "GA", "Helicopters", "0.4"]]) },
      settings,
    });
    expect(report.errors).toEqual({});
    const rows = engine.result(ALLOCATION).rows.filter((r) => r.FY === "FY2028" && r.Pool === "Airfield");
    expect(rows.map((r) => [r["Step 1"], r["Step 2"], r.Share])).toEqual([["GA", "Fixed wing", "0.06"], ["GA", "Helicopters", "0.04"], ["Scheduled", null, "0.9"]]);
  });

  it("uses a node's dated rows for that year instead of its undated rows (covers CALC-ALLOC-002)", () => {
    const { engine } = runState({
      datasets: { allocators: allocators([[null, "T", "Aero", "0.8"], [null, "T", "Comm", "0.2"], ["2028-07-01", "T", "Aero", "0.7"], ["2028-07-01", "T", "Comm", "0.3"]]) },
      settings,
    });
    const aero = (fy: string) => engine.result(ALLOCATION).rows.find((r) => r.FY === fy && r["Step 1"] === "Aero")!.Share;
    expect([aero("FY2028"), aero("FY2029")]).toEqual(["0.8", "0.7"]);
  });

  it("refuses shares that do not add to one, negative shares and loops (covers CALC-ALLOC-003)", () => {
    const bad = (rows: Array<[string | null, string, string, string]>) => runState({ datasets: { allocators: allocators(rows) }, settings }).report.errors[ALLOCATION];
    expect(bad([[null, "A", "B", "0.5"]])).toMatch(/add to 0.5, not 1/);
    expect(bad([[null, "A", "B", "1.5"], [null, "A", "C", "-0.5"]])).toMatch(/negative/);
    expect(bad([[null, "A", "B", "1"], [null, "B", "A", "1"]])).toMatch(/loop|itself/);
  });

  it("spreads every pool's cost along its routes so nothing is lost on Southlake (covers CALC-ALLOC-004)", () => {
    const { engine, report } = runState(southlakeState());
    expect(report.errors).toEqual({});
    for (const ds of ["opex", "capex"]) {
      const before = engine.result(`input:${ds}`).rows.reduce((t, r) => t.plus(String(r.Amount ?? 0)), new Decimal(0));
      const after = engine.result(allocatedId(ds)).rows.reduce((t, r) => t.plus(String(r.Amount ?? 0)), new Decimal(0));
      expect(after.toString(), ds).toBe(before.toString());
    }
    // Corporate reaches helicopters through Airfield, Airfield till and General aviation.
    const heli = engine.result(ALLOCATION).rows.find((r) => r.Version === "Base" && r.FY === "FY2028" && r.Pool === "Corporate" && r["Step 4"] === "Helicopters");
    expect(heli!.Share).toBe(new Decimal("0.30").times("0.95").times("0.06").times("0.45").toString());
  });
});

describe("charge volumes", () => {
  it("sum each charge's basis over the traffic that matches its filled attributes (covers CALC-CHG-001)", () => {
    const { engine, report } = runState(southlakeState());
    expect(report.errors).toEqual({});
    const v = (charge: string) => engine.result(CHARGE_VOLUMES).rows.find((r) => r.Version === "Base" && r.FY === "FY2028" && r.Charge === charge)!.Volume as number;
    const t = engine.result("input:traffic").rows.filter((r) => r.Version === "Base" && r.FY === "FY2028");
    const sum = (f: (r: Table["rows"][number]) => boolean, col: string) => t.filter(f).reduce((s, r) => s + (r[col] as number), 0);
    expect(v("International passenger")).toBe(sum((r) => r.Market === "International", "Passengers"));
    expect(v("Landing 30t and over")).toBe(sum((r) => r["Weight band"] === "30t and over", "MCTOW"));
    expect(v("Peak movement surcharge")).toBe(sum((r) => r["Time band"] === "Peak", "Movements"));
    expect(v("Helicopter landing")).toBe(sum((r) => r.Aircraft === "Helicopter", "Movements"));
  });
});
