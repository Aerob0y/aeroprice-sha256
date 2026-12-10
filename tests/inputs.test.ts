import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/inputs/csv.js";
import { loadCsv } from "../src/inputs/load.js";
import { memberPath } from "../src/inputs/hierarchy.js";

const marking = {
  dataset: "opex",
  columns: [
    { name: "Date", role: "date", type: "date" },
    { name: "Division", role: "dimension", type: "string" },
    { name: "Department", role: "dimension", type: "string" },
    { name: "Cost centre", role: "dimension", type: "string" },
    { name: "Amount", role: "fact", type: "decimal", unit: "NZD000" },
    { name: "Note", role: "ignore", type: "string" },
  ],
  hierarchies: [{ name: "Cost structure", levels: ["Division", "Department", "Cost centre"] }],
};
const HEADER = "Date,Division,Department,Cost centre,Amount,Note\n";

describe("CSV reader", () => {
  it("reads quotes, escaped quotes, CRLF and a byte-order mark (covers INP-CSV-001)", () => {
    const text = '﻿a,b\r\n"x, y","say ""hi"""\r\n3,\n';
    expect(parseCsv(text)).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["3", ""]]);
  });
  it("refuses an unclosed quote (covers INP-CSV-001)", () => {
    expect(() => parseCsv('a\n"open')).toThrow(/not closed/);
  });
});

describe("column marking", () => {
  it("converts cells to their marked types and drops ignored columns (covers INP-MARK-001)", () => {
    const { table, issues } = loadCsv(HEADER + '2027-07-01,Ops,Terminal,Cleaning,"1,500.50",hello\n2027-07-01,Corp,Insurance,,-0.0,\n', marking);
    expect(issues).toEqual([]);
    expect(table!.rows).toEqual([
      { Date: "2027-07-01", Division: "Ops", Department: "Terminal", "Cost centre": "Cleaning", Amount: "1500.5" },
      { Date: "2027-07-01", Division: "Corp", Department: "Insurance", "Cost centre": null, Amount: "0" },
    ]);
  });

  it("reports bad dates, bad numbers and short rows with their row numbers (covers INP-MARK-002)", () => {
    const { table, issues } = loadCsv(HEADER + "2027-02-30,Ops,T,C,1,\n2027-07-01,Ops,T,C,abc,\n2027-07-01,Ops\n", marking);
    expect(table).toBeNull();
    expect(issues.map((i) => [i.row, i.column])).toEqual([[2, "Date"], [3, "Amount"], [4, undefined]]);
  });

  it("reports missing columns as errors and unmarked columns as warnings (covers INP-MARK-003)", () => {
    const missing = loadCsv("Date,Division\n2027-07-01,Ops\n", marking);
    expect(missing.table).toBeNull();
    expect(missing.issues.filter((i) => i.level === "error").map((i) => i.column)).toContain("Amount");
    const extra = loadCsv(HEADER.trim() + ",Extra\n2027-07-01,Ops,T,C,1,,x\n", marking);
    expect(extra.table).not.toBeNull();
    expect(extra.issues).toEqual([expect.objectContaining({ level: "warning", column: "Extra" })]);
  });
});

describe("hierarchies", () => {
  it("allows ragged lower levels and identifies members by path (covers INP-HIER-001)", () => {
    const { table } = loadCsv(HEADER + "2027-07-01,Corp,Insurance,,1,\n2027-07-01,Ops,Stage 1,Fitout,1,\n2027-07-01,Ops,Stage 2,Fitout,1,\n", marking);
    const h = marking.hierarchies[0]!;
    expect(table!.rows.map((r) => memberPath(r, h))).toEqual([
      ["Corp", "Insurance"], ["Ops", "Stage 1", "Fitout"], ["Ops", "Stage 2", "Fitout"],
    ]);
  });

  it("refuses a blank level with a filled level below it, or a blank top level (covers INP-HIER-002)", () => {
    const gap = loadCsv(HEADER + "2027-07-01,Corp,,Payroll,1,\n", marking);
    expect(gap.table).toBeNull();
    expect(gap.issues[0]).toMatchObject({ row: 2, column: "Department" });
    const top = loadCsv(HEADER + "2027-07-01,,Dept,CC,1,\n", marking);
    expect(top.issues[0]).toMatchObject({ row: 2, column: "Division" });
  });

  it("refuses a hierarchy level that is not a dimension column (covers INP-HIER-003)", () => {
    const bad = { ...marking, hierarchies: [{ name: "Bad", levels: ["Division", "Amount"] }] };
    const { table, issues } = loadCsv(HEADER + "2027-07-01,Ops,T,C,1,\n", bad);
    expect(table).toBeNull();
    expect(issues[0]).toMatchObject({ column: "Amount" });
  });
});
