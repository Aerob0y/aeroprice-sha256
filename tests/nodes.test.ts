import { describe, expect, it } from "vitest";
import { Engine } from "../src/engine/engine.js";
import { allNodes } from "../src/calc/registry.js";
import { financialYearOf } from "../src/calc/time.js";
import type { ModelState } from "../src/contracts/state.js";

const traffic = (rows: Array<[string, string, number]>): ModelState["datasets"][string] => ({
  name: "traffic",
  columns: [
    { name: "Version", role: "dimension", type: "string" },
    { name: "Date", role: "date", type: "date" },
    { name: "Airline", role: "dimension", type: "string" },
    { name: "Unit", role: "dimension", type: "string" },
    { name: "Group", role: "dimension", type: "string" },
    { name: "Passengers", role: "fact", type: "integer" },
  ],
  rows: rows.map(([date, unit, pax]) => ({ Version: "V", Date: date, Airline: "A", Unit: unit, Group: "D", Passengers: pax })),
});

const settings = { firstFY: 2028, lastFY: 2029, yearEndMonth: 6, trafficVersion: "V" };

describe("timegrid", () => {
  it("lists each financial year with its year end and mid-year timing (covers CALC-TIME-001)", () => {
    const e = new Engine(allNodes);
    e.run({ datasets: { traffic: traffic([]) }, settings });
    expect(e.result("timegrid").rows).toEqual([
      { fy: "FY2028", yearIndex: 0, yearEnd: "2028-06-30", discountYears: "0.5" },
      { fy: "FY2029", yearIndex: 1, yearEnd: "2029-06-30", discountYears: "1.5" },
    ]);
  });

  it("names a financial year by the calendar year it ends in (covers CALC-TIME-002)", () => {
    expect(financialYearOf("2027-06-30", 6)).toBe(2027);
    expect(financialYearOf("2027-07-01", 6)).toBe(2028);
    expect(financialYearOf("2027-12-31", 12)).toBe(2027);
    expect(financialYearOf("2028-03-31", 3)).toBe(2028);
  });
});

describe("volumes", () => {
  it("sums passengers by financial year and unit, inside the horizon only (covers CALC-VOL-001)", () => {
    const e = new Engine(allNodes);
    e.run({
      datasets: {
        traffic: traffic([
          ["2027-06-01", "Jet", 999], // FY2027: outside horizon
          ["2027-07-01", "Jet", 100],
          ["2028-06-01", "Jet", 50],
          ["2028-07-01", "Jet", 10],
          ["2027-08-01", "Turboprop", 7],
        ]),
      },
      settings,
    });
    expect(e.result("volumes").rows).toEqual([
      { fy: "FY2028", unit: "Jet", passengers: 150 },
      { fy: "FY2028", unit: "Turboprop", passengers: 7 },
      { fy: "FY2029", unit: "Jet", passengers: 10 },
    ]);
  });

  it("refuses passenger counts that are not whole numbers of zero or more (covers CALC-VOL-002)", () => {
    const e = new Engine(allNodes);
    expect(() => e.run({ datasets: { traffic: traffic([["2027-07-01", "Jet", -1]]) }, settings })).toThrow(/whole number/);
    expect(() => e.run({ datasets: { traffic: traffic([["2027-07-01", "Jet", 1.5]]) }, settings })).toThrow(/whole number/);
  });
});
