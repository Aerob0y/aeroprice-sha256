import { describe, expect, it } from "vitest";
import { Engine } from "../src/engine/engine.js";
import { allNodes } from "../src/calc/registry.js";
import { financialYearOf } from "../src/calc/time.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";

const versions: Table = {
  name: "versions",
  columns: [
    { name: "Version", role: "dimension", type: "string" },
    { name: "Parent", role: "dimension", type: "string" },
  ],
  rows: [{ Version: "V", Parent: null }],
};

const traffic = (rows: Array<[string, string, number]>): Table => ({
  name: "traffic",
  columns: [
    { name: "Version", role: "dimension", type: "string" },
    { name: "Date", role: "date", type: "date" },
    { name: "Market", role: "dimension", type: "string" },
    { name: "Aircraft", role: "dimension", type: "string" },
    { name: "Passengers", role: "fact", type: "integer" },
    { name: "Movements", role: "fact", type: "integer" },
    { name: "MCTOW", role: "fact", type: "integer" },
  ],
  rows: rows.map(([date, aircraft, pax]) => ({
    Version: "V", Date: date, Market: "Domestic", Aircraft: aircraft, Passengers: pax, Movements: 1, MCTOW: 10,
  })),
});

const settings = { firstFY: 2028, lastFY: 2029, yearEndMonth: 6, trafficVersion: "V" };
const state = (t: Table): ModelState => ({ datasets: { traffic: t, versions }, settings });

describe("timegrid", () => {
  it("lists each financial year with its year end and mid-year timing (covers CALC-TIME-001)", () => {
    const e = new Engine(allNodes);
    e.run(state(traffic([])));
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
  it("sums by financial year, market and aircraft, inside the horizon only (covers CALC-VOL-001)", () => {
    const e = new Engine(allNodes);
    e.run(state(traffic([
      ["2027-06-01", "Jet", 999], // FY2027: outside horizon
      ["2027-07-01", "Jet", 100],
      ["2028-06-01", "Jet", 50],
      ["2028-07-01", "Jet", 10],
      ["2027-08-01", "Turboprop", 7],
    ])));
    expect(e.result("volumes").rows).toEqual([
      { fy: "FY2028", market: "Domestic", aircraft: "Jet", passengers: 150, movements: 2, mctow: 20 },
      { fy: "FY2028", market: "Domestic", aircraft: "Turboprop", passengers: 7, movements: 1, mctow: 10 },
      { fy: "FY2029", market: "Domestic", aircraft: "Jet", passengers: 10, movements: 1, mctow: 10 },
    ]);
  });

  it("refuses counts that are not whole numbers of zero or more (covers CALC-VOL-002)", () => {
    const e = new Engine(allNodes);
    expect(e.run(state(traffic([["2027-07-01", "Jet", -1]]))).errors.volumes).toMatch(/whole number/);
    expect(e.run(state(traffic([["2027-07-01", "Jet", 1.5]]))).errors.volumes).toMatch(/whole number/);
  });
});
