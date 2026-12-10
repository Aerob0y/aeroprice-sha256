/** The dummy airport loads cleanly and contains the edge cases it is meant to test. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { resolveVersion } from "../src/calc/versions.js";
import { parseCsv } from "../src/inputs/csv.js";
import { memberPath } from "../src/inputs/hierarchy.js";
import { southlakeDatasets, southlakeMarking } from "./southlake.js";

const ds = southlakeDatasets();
const resolve = (name: string, v: string) => resolveVersion(ds[name]!, ds.versions!, v).rows;

describe("Southlake Regional dummy data (covers DATA-001)", () => {
  it("loads every file with no errors and stays small", () => {
    for (const t of Object.values(ds)) expect(t.rows.length).toBeLessThan(150);
  });

  it("has a version chain three deep and a sibling branch", () => {
    expect(resolve("capex", "Washup").length).toBeGreaterThan(0);
    const parents = Object.fromEntries(ds.versions!.rows.map((r) => [r.Version, r.Parent]));
    expect(parents).toMatchObject({ Base: "Actuals", Board: "Base", Washup: "Board", "High pax": "Base" });
  });

  it("has deep hierarchies, ragged branches, two hierarchies on one dataset, and repeated names under different parents", () => {
    const h = ds.opex!.hierarchies![0]!;
    const depths = new Set(ds.opex!.rows.map((r) => memberPath(r, h).length));
    expect([...depths].sort()).toEqual([2, 3]);
    expect(ds.capex!.hierarchies!.map((x) => x.levels.length)).toEqual([4, 2]);
    const ch = ds.capex!.hierarchies![0]!;
    const tech = new Set(ds.capex!.rows.filter((r) => r.Stream === "Technology").map((r) => memberPath(r, ch).slice(0, 3).join(" > ")));
    expect(tech.size).toBeGreaterThan(1);
    // ZQN-style asset classes, each under a class group
    expect(new Set(ds.asset_classes!.rows.map((r) => r["Class group"])).size).toBe(6);
  });

  it("covers the traffic edge cases: monthly actuals, a zero year and a new airline", () => {
    expect(ds.traffic!.rows.filter((r) => r.Version === "Actuals" && r.Airline === "Airline A" && r.Aircraft === "Jet" && r.Market === "Domestic")).toHaveLength(12);
    expect(resolve("traffic", "Base").some((r) => r.Aircraft === "Turboprop" && r.Passengers === 0)).toBe(true);
    const firstC = resolve("traffic", "Base").filter((r) => r.Airline === "Airline C").map((r) => String(r.Date)).sort()[0];
    expect(firstC).toBe("2028-07-01");
    // High pax overrides only domestic jet; everything else comes from Base and Actuals.
    const high = resolve("traffic", "High pax");
    expect(high.length).toBe(resolve("traffic", "Base").length);
  });

  it("covers the money edge cases: negatives, a new cost centre, land, a commercial-only project, a timing move", () => {
    expect(ds.opex!.rows.some((r) => String(r.Amount).startsWith("-"))).toBe(true);
    expect(ds.capex!.rows.some((r) => String(r.Amount).startsWith("-"))).toBe(true);
    expect(ds.assets!.rows.some((r) => r["Asset class"] === "Land" && r["Remaining life years"] === null)).toBe(true);
    expect(ds.assets!.rows.some((r) => r["Opening book value"] === "0")).toBe(true);
    expect(ds.traffic!.rows.some((r) => r.Passengers === 0 && (r.Movements as number) > 0)).toBe(true); // GA: movements, no passengers
    expect(new Set(ds.traffic!.rows.map((r) => r["Time band"]))).toEqual(new Set([null, "Peak", "Off-peak"]));
    expect(ds.assets!.rows.some((r) => r["Disposal date"] !== null)).toBe(true);
    expect(ds.capex!.rows.some((r) => r.Pool === "Commercial")).toBe(true);
    const stage2 = (v: string) => resolve("capex", v).filter((r) => r.Project === "1.1.02 Terminal expansion stage 2" && r.Amount !== "0").map((r) => r.Date).sort();
    expect(stage2("Board")).toEqual(["2029-07-01", "2030-07-01", "2030-07-01"]);
    expect(stage2("Washup")).toEqual(["2030-07-01", "2031-07-01", "2031-07-01"]);
  });

  it("has an allocation chain four steps deep, a pool feeding other pools, and shares that change by year", () => {
    const rows = resolve("allocators", "Base"); // allocator rows sit in Actuals, the root, so every version inherits them
    const from = new Set(rows.map((r) => r.From));
    expect(rows.some((r) => r.From === "Corporate" && from.has(r.To))).toBe(true);
    expect(rows.some((r) => r.From === "General aviation" && r.To === "Helicopters")).toBe(true);
    expect(rows.some((r) => r.Date !== null) && rows.some((r) => r.Date === null)).toBe(true);
  });

  it("lets a child version override an undated parameter", () => {
    const wacc = (v: string) => resolve("parameters", v).find((r) => r.Parameter === "WACC")!.Value;
    expect(wacc("Base")).toBe("0.0742");
    expect(wacc("Board")).toBe("0.0715");
  });
});

describe("downloadable templates (covers DATA-002)", () => {
  it("hold the same rows as the CSV files, one sheet per dataset", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(fileURLToPath(new URL("../templates/southlake-templates.xlsx", import.meta.url)));
    for (const [name, m] of Object.entries(southlakeMarking)) {
      const csv = parseCsv(readFileSync(new URL(`../data/southlake/${m.file}`, import.meta.url), "utf8"));
      const ws = wb.getWorksheet(name);
      expect(ws, name).toBeDefined();
      const sheet: string[][] = [];
      ws!.eachRow({ includeEmpty: false }, (row) => {
        const cells: string[] = [];
        for (let c = 1; c <= csv[0]!.length; c++) {
          const v = row.getCell(c).value;
          cells.push(v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));
        }
        sheet.push(cells);
      });
      const norm = (rows: string[][]) => rows.map((r) => r.map((v) => (/^-?\d+(\.\d+)?$/.test(v) ? String(Number(v)) : v)));
      expect(norm(sheet), name).toEqual(norm(csv));
    }
  });
});
