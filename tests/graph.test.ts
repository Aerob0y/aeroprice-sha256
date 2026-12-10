import { describe, expect, it } from "vitest";
import type { CalcNode } from "../src/contracts/node.js";
import { buildGraph } from "../src/engine/graph.js";

const node = (id: string, deps: string[] = []): CalcNode => ({
  id,
  version: 1,
  reads: { datasets: [], settings: [], nodes: deps },
  run: () => ({ name: id, columns: [{ name: "x", role: "fact", type: "integer" }], rows: [] }),
});

describe("dependency graph", () => {
  it("orders every node after the nodes it reads (covers ENG-001)", () => {
    const g = buildGraph([node("c", ["b"]), node("b", ["a"]), node("a")]);
    expect(g.order).toEqual(["a", "b", "c"]);
  });

  it("gives the same order whatever order nodes are registered in (covers ENG-002)", () => {
    const list = [node("d", ["a"]), node("c", ["a"]), node("b"), node("a")];
    const first = buildGraph(list).order;
    expect(buildGraph([...list].reverse()).order).toEqual(first);
    expect(first).toEqual(["a", "b", "c", "d"]);
  });

  it("refuses cycles, unknown dependencies and duplicate ids (covers ENG-003)", () => {
    expect(() => buildGraph([node("a", ["b"]), node("b", ["a"])])).toThrow(/cycle/);
    expect(() => buildGraph([node("a", ["missing"])])).toThrow(/unknown node/);
    expect(() => buildGraph([node("a"), node("a")])).toThrow(/Duplicate/);
  });
});
