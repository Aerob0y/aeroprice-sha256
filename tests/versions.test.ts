import { describe, expect, it } from "vitest";
import { resolveVersion, versionChain } from "../src/calc/versions.js";
import type { Table } from "../src/contracts/table.js";

const versions = (pairs: Array<[string, string | null]>): Table => ({
  name: "versions",
  columns: [
    { name: "Version", role: "dimension", type: "string" },
    { name: "Parent", role: "dimension", type: "string" },
  ],
  rows: pairs.map(([Version, Parent]) => ({ Version, Parent })),
});

const V = versions([["Base", null], ["Board", "Base"], ["Washup", "Board"]]);

const capex = (rows: Array<[string, string | null, string, string]>): Table => ({
  name: "capex",
  columns: [
    { name: "Version", role: "dimension", type: "string" },
    { name: "Date", role: "date", type: "date" },
    { name: "Project", role: "dimension", type: "string" },
    { name: "Amount", role: "fact", type: "decimal" },
  ],
  rows: rows.map(([Version, Date, Project, Amount]) => ({ Version, Date, Project, Amount })),
});

describe("version chain", () => {
  it("lists ancestors from the top down (covers CALC-VER-001)", () => {
    expect(versionChain(V, "Washup")).toEqual(["Base", "Board", "Washup"]);
    expect(versionChain(V, "Base")).toEqual(["Base"]);
  });

  it("refuses unknown versions, unknown parents, loops and duplicates (covers CALC-VER-002)", () => {
    expect(() => versionChain(V, "Nope")).toThrow(/Unknown version/);
    expect(() => versionChain(versions([["A", "Ghost"]]), "A")).toThrow(/unknown parent/);
    expect(() => versionChain(versions([["A", "B"], ["B", "A"]]), "A")).toThrow(/loop/);
    expect(() => versionChain(versions([["A", null], ["A", null]]), "A")).toThrow(/twice/);
  });
});

describe("resolving a version", () => {
  const data = capex([
    ["Base", "2029-07-01", "Stage 2", "100"],
    ["Base", "2029-07-01", "Reseal", "50"],
    ["Board", "2029-07-01", "Stage 2", "120"],
    ["Washup", "2029-07-01", "Stage 2", "0"],
    ["Washup", "2030-07-01", "Stage 2", "120"],
    ["Washup", "2030-07-01", "Stage 2", "5.5"],
  ]);

  it("replaces an ancestor's row with a child's row of the same key and keeps the rest (covers CALC-VER-003)", () => {
    expect(resolveVersion(data, V, "Board").rows).toEqual([
      { Date: "2029-07-01", Project: "Reseal", Amount: "50" },
      { Date: "2029-07-01", Project: "Stage 2", Amount: "120" },
    ]);
  });

  it("adds up rows with the same key within one version, so timing moves use a zero row (covers CALC-VER-004)", () => {
    expect(resolveVersion(data, V, "Washup").rows).toEqual([
      { Date: "2029-07-01", Project: "Reseal", Amount: "50" },
      { Date: "2029-07-01", Project: "Stage 2", Amount: "0" },
      { Date: "2030-07-01", Project: "Stage 2", Amount: "125.5" },
    ]);
  });

  it("treats an undated row as its own key (covers CALC-VER-005)", () => {
    const p = capex([["Base", null, "WACC", "0.0742"], ["Board", null, "WACC", "0.0715"], ["Board", "2029-07-01", "WACC", "0.07"]]);
    expect(resolveVersion(p, V, "Board").rows).toEqual([
      { Date: "2029-07-01", Project: "WACC", Amount: "0.07" },
      { Date: null, Project: "WACC", Amount: "0.0715" },
    ]);
  });

  it("refuses rows whose version is not in the versions list (covers CALC-VER-002)", () => {
    expect(() => resolveVersion(capex([["Typo", null, "X", "1"]]), V, "Base")).toThrow(/not in the versions list/);
  });
});

describe("attribute columns", () => {
  const withAttr = (rows: Array<[string, string, string, string]>): Table => ({
    name: "capex",
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Project", role: "dimension", type: "string" },
      { name: "Commissioning", role: "attribute", type: "date" },
      { name: "Amount", role: "fact", type: "decimal" },
    ],
    rows: rows.map(([Version, Project, Commissioning, Amount]) => ({ Version, Project, Commissioning, Amount })),
  });

  it("are not part of the key, so a child can change them (covers CALC-VER-006)", () => {
    const t = withAttr([["Base", "Stage 2", "2031-06-30", "100"], ["Washup", "Stage 2", "2032-06-30", "100"]]);
    expect(resolveVersion(t, V, "Washup").rows).toEqual([{ Project: "Stage 2", Commissioning: "2032-06-30", Amount: "100" }]);
  });

  it("must agree between rows that are added together (covers CALC-VER-006)", () => {
    const t = withAttr([["Base", "Stage 2", "2031-06-30", "1"], ["Base", "Stage 2", "2032-06-30", "1"]]);
    expect(() => resolveVersion(t, V, "Base")).toThrow(/disagree on Commissioning/);
  });
});
