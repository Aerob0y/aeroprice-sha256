import { describe, expect, it } from "vitest";
import { allNodes } from "../src/calc/registry.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

describe("engine recalculation", () => {
  it("runs every node the first time (covers ENG-004)", () => {
    const engine = new Engine(allNodes);
    const report = engine.run(southlakeState());
    expect(report.ran).toEqual(["timegrid", "volumes"]);
    expect(report.reused).toEqual([]);
  });

  it("reruns nothing when nothing changed (covers ENG-005)", () => {
    const engine = new Engine(allNodes);
    engine.run(southlakeState());
    const second = engine.run(southlakeState());
    expect(second.ran).toEqual([]);
    expect(second.reused).toEqual(["timegrid", "volumes"]);
  });

  it("reruns only the nodes downstream of a change (covers ENG-005)", () => {
    const engine = new Engine(allNodes);
    const state = southlakeState();
    engine.run(state);
    const changed = { ...state, settings: { ...state.settings, trafficVersion: "High pax" } };
    const report = engine.run(changed);
    expect(report.ran).toEqual(["volumes"]);
    expect(report.reused).toEqual(["timegrid"]);
  });

  it("gives identical output hashes when input rows arrive in a different order (covers ENG-006)", () => {
    const a = southlakeState();
    const b = southlakeState();
    b.datasets.traffic!.rows.reverse();
    const ha = new Engine(allNodes).run(a).outputHashes;
    const hb = new Engine(allNodes).run(b).outputHashes;
    expect(hb.volumes).toEqual(ha.volumes);
  });

  it("stops a node from changing its inputs (covers ENG-007)", () => {
    const engine = new Engine([
      {
        id: "naughty",
        version: 1,
        reads: { datasets: ["traffic"], settings: [], nodes: [] },
        run: ({ datasets }) => {
          (datasets.traffic!.rows as unknown[]).push({});
          return { name: "x", columns: [{ name: "x", role: "fact", type: "integer" }], rows: [] };
        },
      },
    ]);
    expect(engine.run(southlakeState()).errors.naughty).toBeDefined();
  });

  it("refuses a result that breaks the Table contract (covers ENG-008)", () => {
    const engine = new Engine([
      {
        id: "bad",
        version: 1,
        reads: { datasets: [], settings: [], nodes: [] },
        run: () => ({ name: "bad", columns: [{ name: "x", role: "fact", type: "integer" }], rows: [{ y: 1 }] }),
      },
    ]);
    expect(engine.run(southlakeState()).errors.bad).toMatch(/missing \[x\]/);
  });

  it("records a failing node's error, skips its dependents and runs the rest (covers ENG-010)", () => {
    const table = { name: "t", columns: [{ name: "x", role: "fact" as const, type: "integer" as const }], rows: [] };
    const engine = new Engine([
      { id: "a", version: 1, reads: { datasets: [], settings: [], nodes: [] }, run: () => { throw new Error("boom"); } },
      { id: "b", version: 1, reads: { datasets: [], settings: [], nodes: ["a"] }, run: () => table },
      { id: "c", version: 1, reads: { datasets: [], settings: [], nodes: [] }, run: () => table },
    ]);
    const report = engine.run(southlakeState());
    expect(report.errors).toEqual({ a: "boom" });
    expect(report.skipped).toEqual(["b"]);
    expect(report.ran).toEqual(["c"]);
    expect(engine.has("b")).toBe(false);
  });
});

describe("engine warnings", () => {
  it("copies a result's Warning column into the run report, on a fresh run and on reuse (covers ENG-015)", () => {
    const warns = (messages: (string | null)[]) => ({
      id: "checks",
      version: 1,
      reads: { datasets: [], settings: [], nodes: [] },
      run: () => ({ name: "checks", columns: [{ name: "Warning", role: "attribute" as const, type: "string" as const }], rows: messages.map((m) => ({ Warning: m })) }),
    });
    const engine = new Engine([warns(["Period P2 is truncated", null])]);
    const state = { datasets: {}, settings: {} };
    expect(engine.run(state).warnings).toEqual({ checks: ["Period P2 is truncated"] });
    const again = engine.run(state);
    expect(again.reused).toEqual(["checks"]);
    expect(again.warnings).toEqual({ checks: ["Period P2 is truncated"] });
    expect(new Engine([warns([])]).run(state).warnings).toEqual({});
    expect(new Engine(allNodes).run(southlakeState()).warnings).toEqual({});
  });
});
