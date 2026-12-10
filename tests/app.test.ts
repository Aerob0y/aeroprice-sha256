import { describe, expect, it } from "vitest";
import { inputNodes, inputNodeId, ALL_YEARS } from "../src/calc/nodes/inputs.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate, toCsv, naturalSort } from "../src/graphing/aggregate.js";
import { suggestMarking, datasetName } from "../src/inputs/suggest.js";
import { applyEdit, emptyState, toModelState, type AppState } from "../src/state/app.js";
import { saveAero, openAero } from "../src/storage/aero.js";
import type { ChartData, ChartSpec } from "../src/contracts/chart.js";
import { foldOther, seriesStyles } from "../src/app/components/Chart.js";
import { southlakeState } from "./southlake.js";

const T = "2026-12-10T00:00:00Z";

function run() {
  const state = southlakeState();
  const engine = new Engine(inputNodes(state.datasets));
  const report = engine.run(state);
  return { engine, report };
}

describe("input nodes", () => {
  it("make one node per dataset with facts, and all run on Southlake (covers CALC-IN-001)", () => {
    const { engine, report } = run();
    expect(engine.order).toEqual(["allocators", "asset_classes", "assets", "capex", "opex", "parameters", "traffic"].map(inputNodeId));
    expect(report.errors).toEqual({});
  });

  it("resolve every version and add up rows by version, financial year and dimensions (covers CALC-IN-002)", () => {
    const { engine } = run();
    const traffic = engine.result(inputNodeId("traffic")).rows;
    const aDomJet = (v: string, fy: string) => traffic.find((r) => r.Version === v && r.FY === fy && r.Airline === "Airline A" && r.Market === "Domestic" && r.Aircraft === "Jet");
    // Monthly actuals become one FY2026 row; Base inherits it.
    const monthly = southlakeState().datasets.traffic!.rows.filter((r) => r.Version === "Actuals" && r.Airline === "Airline A" && r.Market === "Domestic" && r.Aircraft === "Jet");
    expect(monthly).toHaveLength(12);
    expect(aDomJet("Actuals", "FY2026")!.Passengers).toBe(monthly.reduce((t, r) => t + (r.Passengers as number), 0));
    expect({ ...aDomJet("Base", "FY2026"), Version: "x" }).toEqual({ ...aDomJet("Actuals", "FY2026"), Version: "x" });
    expect(aDomJet("High pax", "FY2028")!.Passengers).toBeGreaterThan(aDomJet("Base", "FY2028")!.Passengers as number);
  });

  it("label undated rows as all years (covers CALC-IN-003)", () => {
    const { engine } = run();
    const wacc = engine.result(inputNodeId("parameters")).rows.filter((r) => r.Parameter === "WACC");
    expect(wacc.map((r) => [r.Version, r.FY, r.Value])).toEqual([
      ["Base", ALL_YEARS, "0.0742"], ["Board", ALL_YEARS, "0.0715"], ["High pax", ALL_YEARS, "0.0742"], ["Washup", ALL_YEARS, "0.0715"],
    ]);
  });
});

describe("chart data", () => {
  const spec = (over: Partial<ChartSpec>): ChartSpec => ({
    id: "c", title: "Opex", node: inputNodeId("opex"), measure: "Amount", x: "FY", series: "Division",
    filters: { Version: ["Base"] }, drill: null, type: "stacked", ...over,
  });

  it("adds up the measure by x and series, exactly and in natural order (covers GRA-001)", () => {
    const { engine } = run();
    const data = aggregate(engine.result(inputNodeId("opex")), spec({}));
    expect(data.categories[0]).toBe("FY2026");
    expect(data.categories.at(-1)).toBe("FY2032");
    expect(data.series.map((s) => s.name)).toEqual(["Commercial", "Corporate", "Operations"]);
    expect(data.series[1]!.values[0]).toBe("3200"); // Finance 1300 + HR 800 + Insurance 1100
    expect(["FY10", "FY9", "fy2"].sort(naturalSort)).toEqual(["fy2", "FY9", "FY10"]);
  });

  it("drills down a hierarchy, filling blank ragged levels from the level above (covers GRA-002)", () => {
    const { engine } = run();
    const t = engine.result(inputNodeId("opex"));
    const top = aggregate(t, spec({ drill: { hierarchy: "Cost structure", path: [] } }));
    expect(top.seriesColumn).toBe("Division");
    const corp = aggregate(t, spec({ drill: { hierarchy: "Cost structure", path: ["Corporate"] } }));
    expect(corp.series.map((s) => s.name)).toEqual(["Finance", "Insurance", "People"]);
    const ins = aggregate(t, spec({ drill: { hierarchy: "Cost structure", path: ["Corporate", "Insurance"] } }));
    expect(ins.seriesColumn).toBe("Cost centre");
    expect(ins.series.map((s) => s.name)).toEqual(["Insurance"]);
  });

  it("exports chart data as CSV (covers GRA-003)", () => {
    const csv = toCsv({ categories: ["FY1", "FY2"], series: [{ name: "A, B", values: ["1", null] }], seriesColumn: "x" }, "FY");
    expect(csv).toBe('FY,"A, B"\nFY1,1\nFY2,\n');
  });
});

describe("chart data across versions", () => {
  const capex = (filters: ChartSpec["filters"]): ChartSpec => ({
    id: "c", title: "Capex", node: inputNodeId("capex"), measure: "Amount", x: "FY", series: null,
    filters, drill: { hierarchy: "Capital plan", path: ["Aero Development Plan"] }, type: "stacked",
  });

  it("gives one series per version and never adds versions together (covers GRA-004)", () => {
    const { engine } = run();
    const t = engine.result(inputNodeId("capex"));
    const versions = [...new Set(t.rows.map((r) => String(r.Version)))];
    const all = aggregate(t, capex({}));
    expect(all.versions?.list).toEqual(versions.sort(naturalSort));
    expect(all.versions?.primary).toBe("Base");
    for (const v of versions) {
      const one = aggregate(t, capex({ Version: [v] }));
      expect(one.versions).toBeNull();
      for (const s of one.series) {
        const both = all.series.find((x) => x.group === s.name && x.version === v)!;
        expect(both.name).toBe(`${s.name} (${v})`);
        one.categories.forEach((c, i) => expect(both.values[all.categories.indexOf(c)]).toBe(s.values[i]));
      }
    }
    // FY2028 Terminal: one value per version, none of them the sum across versions.
    const fy = all.categories.indexOf("FY2028");
    const terminal = all.series.filter((s) => s.group === "Terminal");
    expect(terminal.map((s) => s.version)).toEqual(versions);
    const base = aggregate(t, capex({ Version: ["Base"] })).series.find((s) => s.name === "Terminal")!.values[fy]!;
    expect(terminal.find((s) => s.version === "Base")!.values[fy]).toBe(base);
    const sum = terminal.reduce((n, s) => n + Number(s.values[fy] ?? 0), 0);
    expect(terminal.every((s) => Number(s.values[fy] ?? 0) < sum)).toBe(true);
    // The chosen version is the first one selected; the CSV keeps every version in its own column.
    expect(aggregate(t, capex({ Version: ["Board", "Base"] })).versions?.primary).toBe("Board");
    const csv = toCsv(aggregate(t, capex({ Version: ["Base", "Board"] })), "FY");
    expect(csv.split("\n")[0]).toContain("Terminal (Base),Terminal (Board)");
    // A total with no split names each series by its version.
    expect(aggregate(t, { ...capex({}), drill: null }).series.map((s) => s.name)).toEqual(versions);
  });

  it("draws versions in their series' colour, the chosen one solid, each in its own stack (covers GRA-005)", () => {
    const data: ChartData = {
      categories: ["FY1"],
      seriesColumn: "Group",
      versions: { list: ["Base", "Board"], primary: "Board" },
      series: [
        { name: "A (Base)", group: "A", version: "Base", values: ["1"] },
        { name: "A (Board)", group: "A", version: "Board", values: ["2"] },
        { name: "B (Base)", group: "B", version: "Base", values: ["3"] },
      ],
    };
    const [aBase, aBoard, bBase] = seriesStyles(data, "line");
    expect(aBase!.colour).toBe(aBoard!.colour);
    expect(bBase!.colour).not.toBe(aBase!.colour);
    expect(aBoard!.dash).toBe("solid");
    expect(aBase!.dash).not.toBe("solid");
    expect(aBase!.secondary).toBe(true);
    expect(aBase!.stack).not.toBe(aBoard!.stack);
    // Ten groups in two versions: seven kept, the rest folded into "Other" once per version.
    const many: ChartData = {
      categories: ["FY1"],
      seriesColumn: "Group",
      versions: { list: ["Base", "Board"], primary: "Base" },
      series: Array.from({ length: 10 }, (_, g) => ["Base", "Board"].map((v) => ({ name: `G${g} (${v})`, group: `G${g}`, version: v, values: [v === "Base" ? "1" : "10"] }))).flat(),
    };
    const folded = foldOther(many);
    const other = folded.series.filter((s) => s.group === "Other (3)");
    expect(other.map((s) => [s.version, s.values[0]])).toEqual([["Base", "3"], ["Board", "30"]]);
  });
});

describe("app state and edits", () => {
  const raw = [["Date", "Cost centre", "Amount"], ["2027-07-01", "Cleaning", "10"], ["2027-07-01", "Utilities", "5"]];
  const add = (s: AppState) => applyEdit(s, { kind: "addSource", dataset: "opex", source: { fileName: "opex.csv", raw, marking: suggestMarking(raw, "opex") } }, T);

  it("applies edits without changing the old state, and logs each one (covers STATE-001)", () => {
    const s0 = emptyState();
    const s1 = add(s0);
    const s2 = applyEdit(s1, { kind: "setCell", dataset: "opex", row: 1, col: 2, value: "12" }, T);
    expect(s0.sources).toEqual({});
    expect(s1.sources.opex!.raw[1]![2]).toBe("10");
    expect(s2.sources.opex!.raw[1]![2]).toBe("12");
    expect(s2.log.map((l) => l.edit.kind)).toEqual(["addSource", "setCell"]);
  });

  it("refuses edits to things that do not exist (covers STATE-002)", () => {
    const s1 = add(emptyState());
    expect(() => applyEdit(s1, { kind: "setCell", dataset: "nope", row: 1, col: 0, value: "" }, T)).toThrow(/No dataset/);
    expect(() => applyEdit(s1, { kind: "deleteRow", dataset: "opex", row: 9 }, T)).toThrow(/does not exist/);
    expect(() => add(s1)).toThrow(/already/);
  });

  it("turns sources into datasets through the Inputs module (covers STATE-003)", () => {
    const { model, status } = toModelState(add(emptyState()));
    expect(model.datasets.opex!.rows).toHaveLength(2);
    expect(status.opex!.issues).toEqual([]);
  });
});

describe("suggested marking (covers INP-SUG-001)", () => {
  it("guesses date, dimension, fact and ignore from the cells", () => {
    const m = suggestMarking([["Version", "Date", "Cost centre", "Amount", "Count", "Description", "Opened"], ["Base", "2027-07-01", "A", "1.5", "3", "x", "2020-01-01"]], "opex");
    expect(m.columns.map((c) => `${c.role}/${c.type}`)).toEqual([
      "dimension/string", "date/date", "dimension/string", "fact/decimal", "fact/integer", "ignore/string", "attribute/date",
    ]);
    expect(datasetName("C:\\data\\Opex 2027 (draft).csv")).toBe("opex_2027_draft");
  });
});

describe("save file", () => {
  it("round-trips the state with the right password and refuses a wrong one or a changed file (covers STO-001)", async () => {
    const state = { hello: "world", n: [1, 2, 3] };
    const text = await saveAero(state, "correct horse", "test", 1000);
    expect(text).not.toContain("world");
    expect((await openAero(text, "correct horse")).state).toEqual(state);
    await expect(openAero(text, "wrong password")).rejects.toThrow(/Wrong password/);
    const env = JSON.parse(text);
    env.data = env.data.slice(0, -4) + (env.data.endsWith("AAAA") ? "BBBB" : "AAAA");
    await expect(openAero(JSON.stringify(env), "correct horse")).rejects.toThrow(/Wrong password|changed/);
  });

  it("uses a fresh salt and nonce every save, and the standard strength by default (covers STO-002)", async () => {
    const a = JSON.parse(await saveAero({}, "password1", "t", 1000));
    const b = JSON.parse(await saveAero({}, "password1", "t", 1000));
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    await expect(saveAero({}, "short", "t")).rejects.toThrow(/at least 8/);
  });
});
