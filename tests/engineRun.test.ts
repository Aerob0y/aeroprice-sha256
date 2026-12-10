/** Cancelling a run at node boundaries, per-node events, and the worker host built on them. */
import { describe, expect, it } from "vitest";
import { modelNodes } from "../src/calc/registry.js";
import type { ModelState } from "../src/contracts/state.js";
import { Engine, type NodeEvent } from "../src/engine/engine.js";
import { applyMessage, createEngineHost, currentResult, emptyView, type WorkerMessage } from "../src/app/engineHost.js";
import { southlakeState } from "./southlake.js";

const full = (s: ModelState) => modelNodes(s.datasets);
/** A single-input change: one opex amount edited. */
const oneEdit = (s: ModelState): ModelState => {
  const opex = s.datasets.opex!;
  const rows = opex.rows.map((r, i) => (i === 0 ? { ...r, Amount: "123456.78" } : r));
  return { ...s, datasets: { ...s.datasets, opex: { ...opex, rows } } };
};

describe("cancelling a run", () => {
  it("stops at a node boundary and leaves the cache consistent, so a rerun gives the same hashes as a fresh engine (covers ENG-011)", async () => {
    const base = southlakeState();
    const changed = oneEdit(base);
    const fresh = new Engine(full(changed)).run(changed).outputHashes;
    expect(fresh).not.toEqual(new Engine(full(base)).run(base).outputHashes);

    for (const stopAfter of [0, 1, 3, 6]) {
      const engine = new Engine(full(base));
      engine.run(base);
      let seen = 0;
      const cancelled = engine.run(changed, { cancelled: () => seen > stopAfter, onNode: () => { seen += 1; } });
      expect(cancelled.cancelled).toBe(true);
      expect(cancelled.ran.length + cancelled.reused.length).toBe(stopAfter + 1);
      const rerun = engine.run(changed);
      expect(rerun.cancelled).toBeUndefined();
      expect(rerun.outputHashes).toEqual(fresh);
      // And going back to the original state still matches.
      expect(engine.run(base).outputHashes).toEqual(new Engine(full(base)).run(base).outputHashes);
    }

    // The async form cancels the same way.
    const engine = new Engine(full(base));
    let calls = 0;
    const r = await engine.runAsync(changed, { pause: async () => { calls += 1; }, cancelled: () => calls > 2 });
    expect(r.cancelled).toBe(true);
    expect(r.ran).toHaveLength(2);
    expect(engine.run(changed).outputHashes).toEqual(fresh);
  }, 30_000); // several full Southlake runs; the CI runners take about 6 s
});

describe("per-node events", () => {
  it("arrive once per node, in dependency order, each with its result as soon as the node is done (covers ENG-012)", () => {
    const state = southlakeState();
    const nodes = full(state);
    const engine = new Engine(nodes);
    const events: NodeEvent[] = [];
    let finished = false;
    const report = engine.run(state, { onNode: (e) => { events.push(e); expect(finished).toBe(false); } });
    finished = true;
    expect(events.map((e) => e.id)).toEqual(engine.order);
    const pos = new Map(events.map((e, i) => [e.id, i]));
    for (const n of nodes) for (const d of n.reads.nodes) expect(pos.get(d)!).toBeLessThan(pos.get(n.id)!);
    for (const e of events) {
      expect(e.status).toBe("ran");
      expect(e.table).toEqual(engine.result(e.id));
      expect(e.outputHash).toBe(report.outputHashes[e.id]);
    }
    const again: NodeEvent[] = [];
    engine.run(oneEdit(state), { onNode: (e) => again.push(e) });
    expect(again.map((e) => e.id)).toEqual(engine.order);
    expect(new Set(again.map((e) => e.status))).toEqual(new Set(["ran", "reused"]));
  });

  it("report failed and skipped nodes without a result (covers ENG-012)", () => {
    const table = { name: "t", columns: [{ name: "x", role: "fact" as const, type: "integer" as const }], rows: [] };
    const engine = new Engine([
      { id: "a", version: 1, reads: { datasets: [], settings: [], nodes: [] }, run: () => { throw new Error("boom"); } },
      { id: "b", version: 1, reads: { datasets: [], settings: [], nodes: ["a"] }, run: () => table },
    ]);
    const events: NodeEvent[] = [];
    engine.run(southlakeState(), { onNode: (e) => events.push(e) });
    expect(events).toEqual([{ id: "a", status: "failed", error: "boom" }, { id: "b", status: "skipped" }]);
  });
});

describe("engine worker host", () => {
  /** A pause that lets the test decide when the next node may run. */
  function host() {
    const messages: WorkerMessage[] = [];
    const queue: Array<() => void> = [];
    const handle = createEngineHost({ post: (m) => messages.push(m), pause: () => new Promise((r) => queue.push(r)), now: () => 0 });
    const step = async () => { queue.shift()?.(); await new Promise((r) => setTimeout(r, 0)); };
    const drain = async () => { while (queue.length) await step(); };
    return { messages, handle, step, drain };
  }

  it("posts each node's result as it is done, then a done message (covers ENG-013)", async () => {
    const state = southlakeState();
    const { messages, handle, step, drain } = host();
    const finished = handle({ id: 1, model: state });
    await step();
    await step();
    expect(messages.map((m) => m.type)).toEqual(["node", "node"]);
    await drain();
    await finished;
    const order = new Engine(full(state)).order;
    expect(messages.filter((m) => m.type === "node").map((m) => m.type === "node" && m.node)).toEqual(order);
    expect(messages.at(-1)!.type).toBe("done");

    let view = emptyView;
    for (const m of messages.slice(0, 3)) view = applyMessage(view, m, 1);
    expect(Object.keys(currentResult(view)!.results)).toEqual(order.slice(0, 3));
    for (const m of messages.slice(3)) view = applyMessage(view, m, 1);
    expect(Object.keys(currentResult(view)!.results)).toEqual(order);
    expect(view.live).toBeNull();
  });

  it("stops an older run at the next node boundary when a newer request arrives, and the newer run gives fresh-engine hashes (covers ENG-014)", async () => {
    const base = southlakeState();
    const changed = oneEdit(base);
    const { messages, handle, step, drain } = host();
    const first = handle({ id: 1, model: base });
    await step();
    await step();
    await step();
    const second = handle({ id: 2, model: changed });
    await drain();
    await Promise.all([first, second]);
    const fromFirst = messages.filter((m) => m.id === 1);
    expect(fromFirst.every((m) => m.type === "node")).toBe(true);
    expect(fromFirst.length).toBeLessThan(new Engine(full(base)).order.length);
    const done = messages.find((m) => m.type === "done" && m.id === 2);
    expect(done?.type === "done" && done.report.outputHashes).toEqual(new Engine(full(changed)).run(changed).outputHashes);

    // The app keeps only the newest run's messages.
    let view = emptyView;
    for (const m of messages) view = applyMessage(view, m, 2);
    expect(view.done?.id).toBe(2);
    expect(Object.keys(view.done!.results)).toEqual(new Engine(full(changed)).order);
  });
});
