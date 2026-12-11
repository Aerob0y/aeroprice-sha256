import { describe, expect, it } from "vitest";
import { inputNodes, inputNodeId, ALL_YEARS } from "../src/calc/nodes/inputs.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate, toCsv, naturalSort } from "../src/graphing/aggregate.js";
import { suggestMarking, datasetName } from "../src/inputs/suggest.js";
import { readFileSync } from "node:fs";
import { applyEdit, emptyState, openAppState, toModelState, upgradeState, type AppState } from "../src/state/app.js";
import { saveAero, openAero, FORMAT_VERSION } from "../src/storage/aero.js";
import { modelNodes } from "../src/calc/registry.js";
import { PRICES } from "../src/calc/nodes/prices.js";
import { parseCsv } from "../src/inputs/csv.js";
import { DatasetMarking } from "../src/contracts/marking.js";
import { southlakeMarking } from "./southlake.js";
import type { ChartData, ChartSpec } from "../src/contracts/chart.js";
import { foldOther, seriesStyles } from "../src/app/components/Chart.js";
import { southlakeState } from "./southlake.js";
import { sectionOf, tabSections } from "../src/app/tabs.js";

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
    expect(engine.order).toEqual(["allocators", "asset_classes", "assets", "capex", "opex", "other_revenue", "parameters", "traffic"].map(inputNodeId));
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
      ["Base", ALL_YEARS, "0.0742"], ["Board", ALL_YEARS, "0.0715"], ["High pax", ALL_YEARS, "0.0742"], ["Tilt -2%", ALL_YEARS, "0.0742"], ["Washup", ALL_YEARS, "0.0715"],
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
    expect(csv).toBe('FY,"A, B"\nFY1,1\nFY2,\nTotal,1\n');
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

describe("opening older files", () => {
  const DIR = new URL("../data/southlake/", import.meta.url);
  /** Southlake Regional as the app holds it: raw cells, markings and settings. */
  function southlakeApp(): AppState {
    const state = emptyState("Southlake Regional (dummy data)");
    state.settings = JSON.parse(readFileSync(new URL("settings.json", DIR), "utf8"));
    for (const [dataset, m] of Object.entries(southlakeMarking)) {
      state.sources[dataset] = { fileName: m.file, raw: parseCsv(readFileSync(new URL(m.file, DIR), "utf8")), marking: DatasetMarking.parse({ ...m, dataset }) };
    }
    return state;
  }
  /** Save as an older app did: the given format version in the header. */
  async function saveAs(state: unknown, formatVersion: number): Promise<string> {
    const env = JSON.parse(await saveAero(state, "password1", "0.2.0", 1000));
    env.formatVersion = formatVersion;
    return JSON.stringify(env);
  }

  it("refuses a newer format, rejects a header with no version, and steps older formats up (covers STO-003)", async () => {
    expect(JSON.parse(await saveAero({}, "password1", "t", 1000)).formatVersion).toBe(FORMAT_VERSION);
    await expect(openAppState(await saveAs(emptyState(), FORMAT_VERSION + 1), "password1", T)).rejects.toThrow(/newer version/);
    const env = JSON.parse(await saveAero(emptyState(), "password1", "t", 1000));
    delete env.formatVersion;
    await expect(openAero(JSON.stringify(env), "password1")).rejects.toThrow(/not an .aero file/);
    const opened = await openAppState(await saveAs(emptyState(), 1), "password1", T);
    expect(opened.formatVersion).toBe(1);
    expect(opened.state).toEqual(emptyState());
    expect(() => upgradeState({}, 0, T)).toThrow(/can no longer be opened/);
  });

  it("adds missing pricing settings with defaults, lists and logs them, and prices; a current file opens unchanged (covers STO-004)", async () => {
    const current = southlakeApp();
    const old = structuredClone(current);
    for (const k of ["pricingPeriods", "cashFlowTiming", "priceEscalation"]) delete old.settings[k];

    // Before: the engine stops at the pricing periods.
    const before = new Engine(modelNodes(toModelState(old).model.datasets)).run(toModelState(old).model);
    expect(before.errors.periods).toMatch(/needs setting/);

    const opened = await openAppState(await saveAs(old, 1), "password1", T);
    const defaults = emptyState().settings;
    expect(opened.added).toEqual(["cashFlowTiming", "priceEscalation", "pricingPeriods"].map((key) => ({ key, value: defaults[key] })));
    expect(opened.state.log.slice(-3)).toEqual(opened.added.map(({ key, value }) => ({ at: T, edit: { kind: "setSetting", key, value } })));
    expect(opened.state.settings).toEqual({ ...old.settings, ...Object.fromEntries(opened.added.map((a) => [a.key, a.value])) });

    const { model } = toModelState(opened.state);
    const engine = new Engine(modelNodes(model.datasets));
    const report = engine.run(model);
    expect(report.errors).toEqual({});
    expect(engine.result(PRICES).rows.length).toBeGreaterThan(0);

    const same = await openAppState(await saveAero(current, "password1", "t", 1000), "password1", T);
    expect(same.added).toEqual([]);
    expect(same.formatVersion).toBe(FORMAT_VERSION);
    expect(same.state).toEqual(current);
  });
});

describe("tab bar", () => {
  it("groups the result tabs into labelled sections in model order (covers UI-001)", () => {
    // The nodes Southlake gives results for: one tab each.
    const nodes = modelNodes(southlakeState().datasets).map((n) => n.id);
    const sections = tabSections(nodes);
    expect(sections.map((s) => s.name)).toEqual(["Inputs", "Allocation", "Pricing"]);
    expect(sections[0]!.nodes).toEqual(["traffic", "opex", "capex", "assets", "asset_classes", "parameters", "allocators", "other_revenue"].map(inputNodeId));
    expect(sections[1]!.nodes).toEqual(["allocation", "opex_forecast", "allocated:opex", "allocated:capex", "allocated:other_revenue", "charge_volumes"]);
    expect(sections[2]!.nodes.slice(0, 5)).toEqual(["asset_roll", "allocated:asset_roll", "building_blocks", "periods", "prices"]);
    // Every result node has a tab, except the time grid; none is in two sections.
    const all = sections.flatMap((s) => s.nodes);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(nodes.filter((n) => n !== "timegrid").sort());
    // New result nodes (e.g. "What's in the price") land in Pricing, after the known ones.
    expect(sectionOf("price_build_up")).toBe("Pricing");
    expect(sectionOf("something_new")).toBe("Pricing");
    expect(tabSections([...nodes, "zzz_new"])[2]!.nodes.at(-1)).toBe("zzz_new");
    // Inputs and Allocation fit one row at 1024 px (eight tabs at most); Pricing, which every new result joins, wraps.
    for (const s of sections.filter((x) => x.name !== "Pricing")) expect(s.nodes.length).toBeLessThanOrEqual(8);
  });
});
