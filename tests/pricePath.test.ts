/** Price path with a balance carried at the WACC (spec CALC-PATH, GRA-007; chart C23). */
import { describe, expect, it } from "vitest";
import { Decimal } from "../src/calc/decimal.js";
import { allocatedId } from "../src/calc/nodes/allocation.js";
import { ASSET_ROLL } from "../src/calc/nodes/assetRoll.js";
import { BUILDING_BLOCKS } from "../src/calc/nodes/buildingBlocks.js";
import { confirmationNode } from "../src/calc/nodes/confirmation.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { PERIODS } from "../src/calc/nodes/periods.js";
import { AGREED_PRICES, PRICE_PATH, PRICE_PATHS } from "../src/calc/nodes/pricePath.js";
import { PRICES } from "../src/calc/nodes/prices.js";
import { modelNodes } from "../src/calc/registry.js";
import { defaultSpec } from "../src/app/components/Explorer.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

const d = (v: unknown) => new Decimal(String(v));
const ONE = new Decimal(1);
const ZERO = new Decimal(0);
const close = (a: Decimal, b: Decimal | string | number = 0, tol = "1e-20") => a.minus(b).abs().lte(tol);
const WACC = d("0.0742"); // Southlake Base, every year
const TAX = d("0.28");

type PathRow = { Version: string; Target: string; Growth?: string | null; Start?: string | null; End?: string | null };
type AgreedRow = { Version: string; Date: string; Charge: string; Price: string };

/** Southlake with one child of Base per path version, and the price_paths (and agreed_prices) datasets. */
function pathState(paths: PathRow[], agreed: AgreedRow[] = []): ModelState {
  const state = southlakeState();
  const versions = state.datasets.versions!;
  const template = versions.rows.find((r) => r.Version === "Tilt -2%")!;
  for (const v of new Set([...paths.map((p) => p.Version), ...agreed.map((a) => a.Version)])) versions.rows.push({ ...template, Version: v, Parent: "Base" });
  state.datasets[PRICE_PATHS] = {
    name: PRICE_PATHS,
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Target", role: "attribute", type: "string" },
      { name: "Growth", role: "fact", type: "decimal", unit: "rate" },
      { name: "Start", role: "attribute", type: "string" },
      { name: "End", role: "attribute", type: "string" },
    ],
    rows: paths.map((p) => ({ Version: p.Version, Target: p.Target, Growth: p.Growth ?? null, Start: p.Start ?? null, End: p.End ?? null })),
  };
  if (agreed.length) {
    state.datasets[AGREED_PRICES] = {
      name: AGREED_PRICES,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "Date", role: "date", type: "date" },
        { name: "Charge", role: "dimension", type: "string" },
        { name: "Price", role: "fact", type: "decimal", unit: "$ per unit of basis" },
      ],
      rows: agreed.map((a) => ({ ...a })),
    };
  }
  return state;
}

function run(state: ModelState) {
  const engine = new Engine(modelNodes(state.datasets));
  const report = engine.run(state);
  return { engine, report };
}

const TARGETS: PathRow[] = [
  { Version: "Nominal price", Target: "price_nominal" },
  { Version: "Real price", Target: "price_real" },
  { Version: "Nominal revenue", Target: "revenue_nominal" },
  { Version: "Real revenue", Target: "Revenue_Real" },
  { Version: "Custom", Target: "custom", Growth: "0.05" },
  { Version: "Model", Target: "model" },
];
const { engine, report } = run(pathState(TARGETS));
const rows = engine.result(PRICE_PATH).rows;
const of = (v: string, charge: string, t: Table["rows"] = rows) => t.filter((r) => r.Version === v && r.Charge === charge);
const charges = [...new Set(rows.map((r) => String(r.Charge)))];
const cpi = (fy: string) => d(engine.result(inputNodeId("parameters")).rows.find((r) => r.Version === "Base" && r.Parameter === "CPI" && r.FY === fy)!.Value);

describe("price path targets on Southlake", () => {
  it("runs, with a model path (zero balance) for versions without a target (covers CALC-PATH-001)", () => {
    expect(report.errors).toEqual({});
    expect(new Set(rows.map((r) => r.Version))).toEqual(new Set(["Base", "Board", "High pax", "Tilt -2%", "Washup", ...TARGETS.map((t) => t.Version)]));
    for (const r of rows.filter((x) => ["Base", "Model"].includes(String(x.Version)))) {
      expect(r.Target).toBe("model");
      expect(r["Closing balance"]).toBe("0");
      expect(r["Path price"]).toBe(r["Model price"]);
    }
    expect(of("Base", "International passenger").map((r) => r.FY)).toEqual(["FY2028", "FY2029", "FY2030", "FY2031", "FY2032"]);
  });

  it("gives each target its shape: level or CPI-indexed price or revenue, or a custom growth (covers CALC-PATH-001)", () => {
    for (const c of charges) {
      const nominal = of("Nominal price", c).map((r) => d(r["Path price"]));
      expect(nominal.every((p) => p.equals(nominal[0]!)), c).toBe(true);
      const real = of("Real price", c);
      for (let i = 1; i < real.length; i++) expect(close(d(real[i]!["Path price"]).dividedBy(d(real[i - 1]!["Path price"])), ONE.plus(cpi(String(real[i]!.FY))), "1e-25"), c).toBe(true);
      const custom = of("Custom", c);
      for (let i = 1; i < custom.length; i++) expect(close(d(custom[i]!["Path price"]).dividedBy(d(custom[i - 1]!["Path price"])), "1.05", "1e-25"), c).toBe(true);
      const revenue = of("Nominal revenue", c).filter((r) => !d(r.Volume).isZero()).map((r) => d(r["Path revenue"]));
      expect(revenue.every((p) => p.equals(revenue[0]!)), c).toBe(true);
      const realRev = of("Real revenue", c);
      expect(realRev[0]!.Target).toBe("revenue_real");
      for (let i = 1; i < realRev.length; i++) {
        if (d(realRev[i]!.Volume).isZero() || d(realRev[i - 1]!.Volume).isZero()) continue;
        expect(close(d(realRev[i]!["Path revenue"]).dividedBy(d(realRev[i - 1]!["Path revenue"])), ONE.plus(cpi(String(realRev[i]!.FY))), "1e-25"), c).toBe(true);
      }
    }
    // Revenue targets: a year with no volume (turboprop FY2031) earns no path revenue and has no path price.
    const tp = of("Nominal revenue", "Domestic turboprop passenger").find((r) => r.FY === "FY2031")!;
    expect([tp.Volume, tp["Path revenue"], tp["Path price"]]).toEqual(["0", "0", "0"]);
  });

  it("carries the balance at the WACC and closes it at zero at the end of the horizon for each target (covers CALC-PATH-002)", () => {
    for (const t of TARGETS) {
      for (const c of charges) {
        const path = of(t.Version, c);
        let opening = ZERO;
        for (const r of path) {
          const diff = d(r["Model revenue"]).minus(d(r["Path revenue"]));
          expect(close(diff, d(r.Difference))).toBe(true);
          expect(d(r["Opening balance"]).equals(opening)).toBe(true);
          const closing = opening.times(ONE.plus(WACC)).plus(diff.times(ONE.plus(WACC).pow("0.5")));
          expect(close(d(r["Closing balance"]), closing), `${t.Version} ${c} ${String(r.FY)}`).toBe(true);
          opening = d(r["Closing balance"]);
        }
        expect(close(d(path.at(-1)!["Closing balance"])), `${t.Version} ${c}`).toBe(true);
      }
      // the other paths do build a balance part-way (Southlake's model price already rises with CPI, so price_real matches it)
      if (t.Target !== "model" && t.Target !== "price_real") expect(of(t.Version, "International passenger").some((r) => !close(d(r["Closing balance"]), 0, "1"))).toBe(true);
    }
  });

  it("gives the after-tax carry-forward adjustment, and the IRR including it equals the WACC (covers CALC-PATH-004)", () => {
    for (const r of rows) expect(d(r["Carry-forward adjustment"]).equals(d(r["Closing balance"]).negated().times(ONE.minus(TAX)))).toBe(true);
    // (a) Over the whole horizon (the pricing period) the balance closes at zero, so the confirmation
    // with path revenue in place of the model's still passes for every end point (#14).
    const prices = engine.result(PRICES);
    const ids = [BUILDING_BLOCKS, allocatedId(ASSET_ROLL), PERIODS, inputNodeId("parameters")];
    const inputs: Record<string, Table> = {};
    for (const id of ids) inputs[id] = engine.result(id);
    for (const t of TARGETS) {
      const pathRevenue = new Map(rows.filter((r) => r.Version === t.Version).map((r) => [`${String(r.FY)}|${String(r.Charge)}`, String(r["Path revenue"])]));
      const swapped = { ...prices, rows: prices.rows.filter((r) => r.Version === t.Version).map((r) => ({ ...r, Revenue: pathRevenue.get(`${String(r.FY)}|${String(r.Charge)}`)! })) };
      const conf = confirmationNode.run({ datasets: {}, settings: {}, nodes: { ...inputs, [PRICES]: swapped } }).rows;
      expect(conf.length).toBeGreaterThan(0);
      for (const r of conf) expect(r.Pass, `${t.Version} ${String(r["End point"])}`).toBe("Yes");
    }
    // (b) Part-way, the after-tax revenue given up (or gained) on the path, plus the after-tax balance
    // (minus the carry-forward adjustment) received at the end of that year, is worth exactly nothing at the WACC.
    for (const c of charges) for (const t of TARGETS) {
      const path = of(t.Version, c);
      for (let k = 0; k < path.length; k++) {
        let pv = ZERO;
        for (let i = 0; i <= k; i++) pv = pv.plus(d(path[i]!["Path revenue"]).minus(d(path[i]!["Model revenue"])).times(ONE.minus(TAX)).times(d(path[i]!["Discount factor"])));
        pv = pv.plus(d(path[k]!["Carry-forward adjustment"]).negated().dividedBy(ONE.plus(WACC).pow(k + 1)));
        expect(close(pv), `${t.Version} ${c} year ${k + 1}`).toBe(true);
      }
    }
  });
});

describe("agreed prices and the horizon", () => {
  const base = engine.result(PRICES).rows.filter((r) => r.Version === "Base");
  const price = (fy: string, c: string) => String(base.find((r) => r.FY === fy && r.Charge === c)!.Price);

  it("gives a zero balance when the typed prices equal the model's, and carries a typed difference at the WACC (covers CALC-PATH-003)", () => {
    const c = "International passenger";
    const same = ["2027-07-01", "2028-07-01"].flatMap((date, i) => charges.map((ch) => ({ Version: "Agreed", Date: date, Charge: ch, Price: price(i ? "FY2029" : "FY2028", ch) })));
    const off = [{ Version: "Agreed higher", Date: "2028-07-01", Charge: c, Price: d(price("FY2029", c)).plus(1).toString() }];
    const { engine: e, report: rep } = run(pathState([], [...same, ...off]));
    expect(rep.errors).toEqual({});
    const out = e.result(PRICE_PATH).rows;
    for (const r of of("Agreed", c, out).concat(of("Agreed", "Helicopter landing", out))) {
      expect(r.Target).toBe("agreed");
      expect(close(d(r["Closing balance"]))).toBe(true);
    }
    const higher = of("Agreed higher", c, out);
    expect(higher.map((r) => r["Path price"] === r["Model price"])).toEqual([true, false, true, true, true]);
    const diff = d(higher[1]!.Difference);
    expect(close(diff, d(higher[1]!.Volume).dividedBy(-1000))).toBe(true); // $1 more per passenger, in $000
    const g = ONE.plus(WACC);
    expect(close(d(higher[1]!["Closing balance"]), diff.times(g.pow("0.5")))).toBe(true);
    expect(close(d(higher[4]!["Closing balance"]), diff.times(g.pow("0.5")).times(g.pow(3)))).toBe(true);
  });

  it("solves over the chosen horizon, closing at zero at its end, and rejects an unknown target or a bad horizon (covers CALC-PATH-005)", () => {
    const { engine: e, report: rep } = run(pathState([{ Version: "Short", Target: "price_real", Start: "FY2029", End: "2031" }]));
    expect(rep.errors).toEqual({});
    for (const c of charges) {
      const path = of("Short", c, e.result(PRICE_PATH).rows);
      expect(path.map((r) => r.FY)).toEqual(["FY2029", "FY2030", "FY2031"]);
      expect(close(d(path.at(-1)!["Closing balance"]))).toBe(true);
    }
    expect(run(pathState([{ Version: "Bad", Target: "flat" }])).report.errors[PRICE_PATH]).toMatch(/target "flat" for Bad is not one of/);
    expect(run(pathState([{ Version: "Bad", Target: "price_real", Start: "FY2031", End: "FY2029" }])).report.errors[PRICE_PATH]).toMatch(/ends \(FY2029\) before it starts/);
    expect(run(pathState([{ Version: "Bad", Target: "price_real", End: "FY2040" }])).report.errors[PRICE_PATH]).toMatch(/outside the model years/);
    expect(run(pathState([{ Version: "Bad", Target: "price_real", End: "June" }])).report.errors[PRICE_PATH]).toMatch(/should look like FY2030/);
    // the optional datasets are read only when loaded
    const reads = modelNodes(southlakeState().datasets).find((n) => n.id === PRICE_PATH)!.reads.nodes;
    expect(reads).not.toContain(inputNodeId(PRICE_PATHS));
    expect(reads).not.toContain(inputNodeId(AGREED_PRICES));
  });
});

describe("balance chart (C23)", () => {
  it("presets stacked bars of the closing balance by FY, split by end point, for the first version on a path (covers GRA-007)", () => {
    const spec = defaultSpec(engine.result(PRICE_PATH), PRICE_PATH, "Balance carried forward");
    expect(spec).toMatchObject({ node: PRICE_PATH, measure: "Closing balance", x: "FY", series: "End point", type: "stacked", filters: { Version: ["Custom"] } });
    const plain = defaultSpec(run(southlakeState()).engine.result(PRICE_PATH), PRICE_PATH, "Balance carried forward");
    expect(plain.filters).toEqual({ Version: ["Base"] });
  });
});
