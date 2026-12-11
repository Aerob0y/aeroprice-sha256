/** Running the model on a mixed state: one or more datasets taken from another version. */
import { describe, expect, it } from "vitest";
import { modelNodes } from "../src/calc/registry.js";
import { mixState } from "../src/calc/versions.js";
import { mixLabel } from "../src/contracts/run.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { runMix } from "../src/engine/mix.js";
import { southlakeState } from "./southlake.js";

const state = southlakeState();
const engineFor = (s: ModelState) => new Engine(modelNodes(s.datasets));

/** A normal run's results for every node. */
function fullRun(s: ModelState): Record<string, Table> {
  const engine = engineFor(s);
  const report = engine.run(s);
  expect(report.errors).toEqual({});
  return Object.fromEntries(engine.order.map((id) => [id, engine.result(id)]));
}
const full = fullRun(state);

/** One version's rows of a result, relabelled; tables without versions as they are. */
function versionOf(t: Table, version: string, label = version): Table {
  if (!t.columns.some((c) => c.name === "Version")) return t;
  return { ...t, rows: t.rows.filter((r) => r.Version === version).map((r) => ({ ...r, Version: label })) };
}

describe("mixed runs", () => {
  it("labels a mix by its base and each dataset taken from elsewhere (covers ENG-015)", () => {
    expect(mixLabel({ base: "Board" })).toBe("Board");
    expect(mixLabel({ base: "Board", from: { traffic: "Board" } })).toBe("Board");
    expect(mixLabel({ base: "Board", from: { traffic: "High pax", capex: "Washup" } })).toBe("Board + capex from Washup + traffic from High pax");
    expect(mixLabel({ base: "Board", from: { traffic: "High pax" }, label: "Capex and pax" })).toBe("Capex and pax");
  });

  it("prices Board with High pax traffic, labelled with the mix (covers ENG-015)", () => {
    const mix = { base: "Board", from: { traffic: "High pax" } };
    const run = runMix(engineFor(state), state, mix, mixState);
    const label = "Board + traffic from High pax";
    expect(run.label).toBe(label);
    expect(run.errors).toEqual({});
    expect(Object.keys(run.results)).toEqual(engineFor(state).order);
    for (const t of Object.values(run.results)) {
      if (t.columns.some((c) => c.name === "Version")) for (const r of t.rows) expect([label, null]).toContain(r.Version);
    }
    // Traffic is High pax's, capex and opex are Board's.
    expect(run.results["input:traffic"]).toEqual(versionOf(full["input:traffic"]!, "High pax", label));
    expect(run.results["input:capex"]).toEqual(versionOf(full["input:capex"]!, "Board", label));
    expect(run.results["input:opex"]).toEqual(versionOf(full["input:opex"]!, "Board", label));
    // The prices are neither Board's nor High pax's.
    const prices = run.results.prices!;
    expect(prices.rows.length).toBeGreaterThan(0);
    expect(prices).not.toEqual(versionOf(full.prices!, "Board", label));
    expect(prices).not.toEqual(versionOf(full.prices!, "High pax", label));
  });

  it("gives Board's results exactly for Board with Board's own traffic (covers ENG-016)", () => {
    for (const mix of [{ base: "Board" }, { base: "Board", from: { traffic: "Board" } }]) {
      const run = runMix(engineFor(state), state, mix, mixState);
      expect(run.label).toBe("Board");
      expect(run.errors).toEqual({});
      // Nodes that compare one version with another (comparison, washup) have no other version in a mix.
      for (const [id, t] of Object.entries(full)) if (!t.columns.some((c) => c.name === "Base version")) expect(run.results[id], id).toEqual(versionOf(t, "Board"));
    }
  });

  it("refuses an unknown version, or a dataset that is not loaded or has no versions (covers ENG-017)", () => {
    const engine = engineFor(state);
    expect(() => runMix(engine, state, { base: "Nope" }, mixState)).toThrow(/Unknown version "Nope"/);
    expect(() => runMix(engine, state, { base: "Board", from: { traffic: "Nope" } }, mixState)).toThrow(/Unknown version "Nope"/);
    expect(() => runMix(engine, state, { base: "Board", from: { fuel: "Base" } }, mixState)).toThrow(/no dataset called "fuel"/);
    expect(() => runMix(engine, state, { base: "Board", from: { assets: "Base" } }, mixState)).toThrow(/"assets" has no versions/);
  });
});

describe("the state for a mix", () => {
  it("resolves each versioned dataset from its chosen version under the mix's label and lists only that version (covers CALC-VER-007)", () => {
    const s = mixState(state, { base: "Board", from: { traffic: "High pax" } }, "M");
    expect(s.datasets.versions!.rows).toEqual([{ Version: "M", Parent: null }]);
    expect(s.datasets.assets).toBe(state.datasets.assets);
    expect(s.settings).toBe(state.settings);
    for (const name of ["traffic", "capex", "opex", "parameters", "allocators"]) {
      const t = s.datasets[name]!;
      expect(t.columns).toEqual(state.datasets[name]!.columns);
      expect(new Set(t.rows.map((r) => r.Version))).toEqual(new Set(["M"]));
    }
    // Board changes stage 2's cost, so Board's capex differs from Base's; High pax traffic differs from Board's.
    const capex = (v: string) => mixState(state, { base: v }, "M").datasets.capex;
    expect(s.datasets.capex).toEqual(capex("Board"));
    expect(s.datasets.capex).not.toEqual(capex("Base"));
    expect(s.datasets.traffic).toEqual(mixState(state, { base: "High pax" }, "M").datasets.traffic);
    expect(s.datasets.traffic).not.toEqual(mixState(state, { base: "Board" }, "M").datasets.traffic);
  });
});
