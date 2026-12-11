/** Price bridge (C05) and capex against passengers (C06) on mixed runs of Southlake Regional. */
import DecimalBase from "decimal.js";
import { describe, expect, it } from "vitest";
import { modelNodes } from "../src/calc/registry.js";
import { mixState } from "../src/calc/versions.js";
import type { ChartData } from "../src/contracts/chart.js";
import type { RunMix } from "../src/contracts/run.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { runMix } from "../src/engine/mix.js";
import { averagePriceMeasure, BRIDGE_FALL, BRIDGE_RISE, BRIDGE_STEPS, BRIDGE_TOTAL, bridgeData, bridgeRuns, CAPEX_EFFECT, capexPaxData, capexPaxRuns, chargePriceMeasure, OTHER_STEP, PASSENGER_EFFECT, versionedDatasets } from "../src/graphing/bridge.js";
import { bridgeDecorate } from "../src/app/components/Views.js";
import { southlakeState } from "./southlake.js";

const state = southlakeState();
const normal = (() => {
  const e = new Engine(modelNodes(state.datasets));
  e.run(state);
  return (id: string) => e.result(id);
})();
const run = (mix: RunMix): Record<string, Table> => runMix(new Engine(modelNodes(state.datasets)), state, mix, mixState).results;
const Exact = DecimalBase.clone({ precision: 80 });
const valueAt = (d: ChartData, series: string, i: number) => d.series.find((s) => s.name === series)!.values[i];
const avg = (version: string, fy: string) => String(normal("average_price").rows.find((r) => r.Version === version && r.FY === fy)!["Average price"]);

describe("price bridge (C05)", () => {
  it("takes the inputs from the second version one step at a time, in a fixed order, ending at its whole model (covers GRA-PRICE-004)", () => {
    const versioned = versionedDatasets(state.datasets);
    expect(versioned).toEqual(["allocators", "capex", "opex", "other_revenue", "parameters", "traffic"]);
    const runs = bridgeRuns("Board", "High pax", versioned);
    expect(runs.map((r) => r.name)).toEqual(["Board", ...BRIDGE_STEPS.map((s) => s.name)]);
    expect(runs.map((r) => r.name).slice(1)).toEqual(["Allocation", "Timing and parameters", "Capex and assets", "Traffic", "Opex and other revenue"]);
    expect(runs[0]!.mix).toEqual({ base: "Board", from: {} });
    expect(runs[3]!.mix).toEqual({ base: "Board", from: { allocators: "High pax", parameters: "High pax", capex: "High pax" } });
    expect(Object.keys(runs.at(-1)!.mix.from!).sort()).toEqual(versioned);
    // A dataset with versions that no step names goes in a last step, so the bridge still ends at B.
    expect(bridgeRuns("A", "B", ["capex", "fuel"]).map((r) => r.name).at(-1)).toBe(OTHER_STEP);
    expect(bridgeRuns("A", "B", ["capex", "fuel"]).at(-1)!.mix.from).toEqual({ capex: "B", fuel: "B" });
    // The last run is B's own model: its prices are B's normal prices.
    const last = run(runs.at(-1)!.mix).average_price!;
    expect(last.rows.map((r) => r["Average price"])).toEqual(normal("average_price").rows.filter((r) => r.Version === "High pax").map((r) => r["Average price"]));
  }, 60_000);

  it("adds from A's price to B's exactly, showing a step with no change at zero (covers GRA-PRICE-005)", () => {
    const runs = bridgeRuns("Board", "High pax", versionedDatasets(state.datasets));
    const results = runs.map((r) => run(r.mix));
    for (const fy of ["FY2028", "FY2032"]) {
      const data = bridgeData(runs, results, averagePriceMeasure(fy), "High pax");
      expect(data.categories).toEqual(["Board", "Allocation", "Timing and parameters", "Capex and assets", "Traffic", "Opex and other revenue", "High pax"]);
      expect(valueAt(data, BRIDGE_TOTAL, 0)).toBe(new Exact(avg("Board", fy)).toString());
      expect(valueAt(data, BRIDGE_TOTAL, 6)).toBe(new Exact(avg("High pax", fy)).toString());
      const steps = [1, 2, 3, 4, 5].map((i) => valueAt(data, BRIDGE_RISE, i) ?? valueAt(data, BRIDGE_FALL, i));
      expect(steps.every((v) => v !== null)).toBe(true);
      const end = steps.reduce((t, v) => t.plus(v!), new Exact(valueAt(data, BRIDGE_TOTAL, 0)!));
      expect(end.toString()).toBe(valueAt(data, BRIDGE_TOTAL, 6));
      // Board and High pax share allocators and opex: those steps are zero (shown at zero); Board's own WACC, its stage 2 cost and High pax traffic move the price.
      expect(valueAt(data, BRIDGE_RISE, 1)).toBe("0");
      expect(steps.map((v) => !new Exact(v!).isZero())).toEqual([false, true, true, true, false]);
    }
    // One charge's price works the same way.
    const charge = bridgeData(runs, results, chargePriceMeasure("International passenger", "FY2030"), "High pax");
    const row = (v: string) => String(normal("prices").rows.find((r) => r.Version === v && r.FY === "FY2030" && r.Charge === "International passenger")!.Price);
    expect([valueAt(charge, BRIDGE_TOTAL, 0), valueAt(charge, BRIDGE_TOTAL, 6)]).toEqual([new Exact(row("Board")).toString(), new Exact(row("High pax")).toString()]);
    expect(() => bridgeData(runs, results, chargePriceMeasure("Nope", "FY2030"), "High pax")).toThrow(/no Price in prices/);

    // Drawn as a waterfall: totals from zero, each step floating from the level before it to the level after it.
    const toy: ChartData = { categories: ["A", "s1", "s2", "B"], seriesColumn: "Step", versions: null, series: [
      { name: BRIDGE_TOTAL, values: ["10", null, null, "9"] },
      { name: BRIDGE_RISE, values: [null, "2", null, null] },
      { name: BRIDGE_FALL, values: [null, null, "-3", null] },
    ] };
    const option = bridgeDecorate({ xAxis: {}, yAxis: {}, series: toy.series.map((s) => ({ name: s.name, type: "bar", data: [] })) }, toy) as { series: { name: string; data: (number | null)[] }[]; legend: { show: boolean } };
    const drawn = Object.fromEntries(option.series.map((s) => [s.name, s.data]));
    expect(drawn.base).toEqual([0, 10, 9, 0]);
    expect(drawn[BRIDGE_TOTAL]).toEqual([10, null, null, 9]);
    expect(drawn[BRIDGE_RISE]).toEqual([null, 2, null, null]);
    expect(drawn[BRIDGE_FALL]).toEqual([null, null, 3, null]);
    expect(option.legend.show).toBe(false);
  }, 120_000);
});

describe("capex against passengers (C06)", () => {
  it("prices the four capex x traffic runs and splits the change into a passenger and a capex effect (covers GRA-PRICE-006)", () => {
    const runs = capexPaxRuns("Board", "High pax");
    expect(runs.map((r) => r.mix)).toEqual([
      { base: "Board", from: {} },
      { base: "Board", from: { traffic: "High pax" } },
      { base: "Board", from: { capex: "High pax" } },
      { base: "Board", from: { capex: "High pax", traffic: "High pax" } },
    ]);
    const { lines, effects } = capexPaxData(runs, runs.map((r) => run(r.mix)));
    expect(lines.series.map((s) => s.name)).toEqual(["Board capex, Board traffic", "Board capex, High pax traffic", "High pax capex, Board traffic", "High pax capex, High pax traffic"]);
    const at = (d: ChartData, s: string, fy: string) => d.series.find((x) => x.name === s)!.values[d.categories.indexOf(fy)]!;
    for (const fy of lines.categories) {
      // This capex and traffic is the version itself.
      expect(at(lines, "Board capex, Board traffic", fy)).toBe(new Exact(avg("Board", fy)).toString());
      const own = new Exact(at(lines, "Board capex, Board traffic", fy));
      expect(at(effects, PASSENGER_EFFECT, fy)).toBe(own.minus(at(lines, "Board capex, High pax traffic", fy)).toString());
      expect(at(effects, CAPEX_EFFECT, fy)).toBe(own.minus(at(lines, "High pax capex, Board traffic", fy)).toString());
    }
    // Board has more capex than High pax (Base's plan): a positive capex effect; High pax has more passengers: Board's lower traffic raises its price.
    const fy = "FY2032";
    expect(new Exact(at(effects, CAPEX_EFFECT, fy)).gt(0)).toBe(true);
    expect(new Exact(at(effects, PASSENGER_EFFECT, fy)).gt(0)).toBe(true);
  }, 120_000);
});
