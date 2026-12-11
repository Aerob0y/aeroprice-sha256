/** Locked past years and past revenue: the implicit wash-up (spec CALC-PRC-012..014). */
import { describe, expect, it } from "vitest";
import { Decimal } from "../src/calc/decimal.js";
import { CONFIRMATION } from "../src/calc/nodes/confirmation.js";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { PAST_PRICES, PRICES } from "../src/calc/nodes/prices.js";
import { modelNodes } from "../src/calc/registry.js";
import type { ModelState } from "../src/contracts/state.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

const d = (v: unknown) => new Decimal(String(v));
const ZERO = new Decimal(0);
type Row = { Version?: string; Date: string | null; Charge: string; Price?: string | null; Revenue?: string | null };

/** Southlake with a "Locked" version (child of Base) and a past_prices dataset. */
function lockedState(rows: Row[]): ModelState {
  const state = southlakeState();
  const versions = state.datasets.versions!;
  versions.rows.push({ ...versions.rows.find((r) => r.Version === "Tilt -2%")!, Version: "Locked", Parent: "Base" });
  const past: Table = {
    name: PAST_PRICES,
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Date", role: "date", type: "date" },
      { name: "Charge", role: "dimension", type: "string" },
      { name: "Price", role: "fact", type: "decimal", unit: "$ per unit of basis" },
      { name: "Revenue", role: "fact", type: "decimal", unit: "$000" },
    ],
    rows: rows.map((r) => ({ Version: r.Version ?? "Locked", Date: r.Date, Charge: r.Charge, Price: r.Price ?? null, Revenue: r.Revenue ?? null })),
  };
  state.datasets[PAST_PRICES] = past;
  return state;
}

function run(state: ModelState) {
  const engine = new Engine(modelNodes(state.datasets));
  const report = engine.run(state);
  return { engine, report };
}

const base = run(southlakeState()).engine.result(PRICES).rows;
const charges = [...new Set(base.map((r) => String(r.Charge)))];
const at = (rows: Table["rows"], v: string, fy: string, charge: string) => rows.find((r) => r.Version === v && r.FY === fy && r.Charge === charge)!;
const pv = (rows: Table["rows"], col: string) => rows.reduce((s, r) => s.plus(d(r[col]).times(d(r["Discount factor"]))), ZERO);
const close = (a: Decimal, b: Decimal, tol = "1e-20") => a.minus(b).abs().lte(tol);

describe("locked years on Southlake", () => {
  it("locking two years at the solved prices gives the unlocked prices and the same whole-period PV (covers CALC-PRC-012, CALC-PRC-013)", () => {
    const rows = charges.flatMap((c) => [
      { Date: "2027-07-01", Charge: c, Price: String(at(base, "Base", "FY2028", c).Price) },
      { Date: "2028-07-01", Charge: c, Price: String(at(base, "Base", "FY2029", c).Price) },
    ]);
    const { engine, report } = run(lockedState(rows));
    expect(report.errors).toEqual({});
    const prices = engine.result(PRICES).rows;
    for (const c of charges) {
      const locked = prices.filter((r) => r.Version === "Locked" && r.Charge === c);
      const unlocked = prices.filter((r) => r.Version === "Base" && r.Charge === c);
      // FY2028 and FY2029 are locked; the rest of the charge's period (the levy's runs from FY2027) is not.
      expect(locked.map((r) => r.Locked)).toEqual(locked.map((r) => (r.FY === "FY2028" || r.FY === "FY2029" ? "Yes" : "No")));
      locked.forEach((r, i) => expect(close(d(r.Price), d(unlocked[i]!.Price)), `${c} ${String(r.FY)}`).toBe(true));
      expect(close(pv(locked, "Revenue"), pv(unlocked, "Revenue")), c).toBe(true);
      expect(close(pv(locked, "Revenue"), pv(locked, "Revenue requirement")), c).toBe(true);
    }
  });

  it("nets higher past revenue off the requirement, so the remaining years' price is lower and the period still recovers its PV (covers CALC-PRC-012, CALC-PRC-013)", () => {
    const c = "International passenger";
    const fy28 = at(base, "Base", "FY2028", c);
    const higher = d(fy28.Revenue).times("1.1");
    const { engine, report } = run(lockedState([
      { Date: "2027-07-01", Charge: c, Revenue: higher.toString() },
      { Date: "2028-07-01", Charge: c, Price: "20", Revenue: null },
    ]));
    expect(report.errors).toEqual({});
    const prices = engine.result(PRICES).rows;
    const locked = prices.filter((r) => r.Version === "Locked" && r.Charge === c);
    // FY2028: the known revenue is the actual revenue given; the price shown is what it implies
    expect(locked[0]!.Revenue).toBe(higher.toString());
    expect(close(d(locked[0]!.Price), higher.times(1000).dividedBy(d(locked[0]!.Volume)))).toBe(true);
    // FY2029: set price x current volume
    expect(locked[1]!.Price).toBe("20");
    expect(close(d(locked[1]!.Revenue), d("20").times(d(locked[1]!.Volume)).dividedBy(1000))).toBe(true);
    // FY2030 onward: lower than Base because FY2028 over-recovered and FY2029's set price is above Base's
    expect(d(at(base, "Base", "FY2029", c).Price).lt(20)).toBe(true);
    for (const fy of ["FY2030", "FY2031", "FY2032"]) expect(d(at(prices, "Locked", fy, c).Price).lt(d(at(base, "Base", fy, c).Price)), fy).toBe(true);
    expect(close(pv(locked, "Revenue"), pv(locked, "Revenue requirement"))).toBe(true);
    // other charges are untouched, and the IRR still equals the WACC for every end point (CALC-CONF-002)
    const other = prices.filter((r) => r.Version === "Locked" && r.Charge === "Helicopter landing").map((r) => r.Price);
    expect(other).toEqual(base.filter((r) => r.Version === "Base" && r.Charge === "Helicopter landing").map((r) => r.Price));
    expect(engine.result(CONFIRMATION).rows.filter((r) => r.Version === "Locked").every((r) => r.Pass === "Yes")).toBe(true);
  });

  it("takes the revenue given over set price x volume, keeps a set price as shown, and solves nothing when every year is locked (covers CALC-PRC-012)", () => {
    const c = "Helicopter landing";
    const years = ["2027-07-01", "2028-07-01", "2029-07-01", "2030-07-01", "2031-07-01"];
    const { engine, report } = run(lockedState(years.map((y, i) => ({ Date: y, Charge: c, Price: String(100 + i), Revenue: i === 0 ? "5" : null }))));
    expect(report.errors).toEqual({});
    const locked = engine.result(PRICES).rows.filter((r) => r.Version === "Locked" && r.Charge === c);
    expect(locked.map((r) => r.Price)).toEqual(["100", "101", "102", "103", "104"]);
    expect(locked[0]!.Revenue).toBe("5");
    expect(close(d(locked[1]!.Revenue), d("101").times(d(locked[1]!.Volume)).dividedBy(1000))).toBe(true);
  });
});

describe("the past_prices dataset", () => {
  it("is read by prices only when loaded; a blank row unlocks a parent's year; an unknown charge or an undated row is an error (covers CALC-PRC-014)", () => {
    const reads = (state: ModelState) => modelNodes(state.datasets).find((n) => n.id === PRICES)!.reads.nodes;
    expect(reads(southlakeState())).not.toContain(inputNodeId(PAST_PRICES));
    expect(reads(lockedState([]))).toContain(inputNodeId(PAST_PRICES));
    // A row in Base is inherited by Locked; Locked's blank row for the same key unlocks it there.
    const c = "International passenger";
    const { engine } = run(lockedState([
      { Version: "Base", Date: "2027-07-01", Charge: c, Price: "1" },
      { Version: "Locked", Date: "2027-07-01", Charge: c, Price: null, Revenue: null },
    ]));
    const prices = engine.result(PRICES).rows;
    expect(at(prices, "Base", "FY2028", c).Price).toBe("1");
    expect(at(prices, "Locked", "FY2028", c).Locked).toBe("No");
    expect(at(prices, "High pax", "FY2028", c).Locked).toBe("Yes");
    expect(run(lockedState([{ Date: "2027-07-01", Charge: "Interntional passenger", Price: "1" }])).report.errors[PRICES]).toMatch(/"Interntional passenger" \(Locked\) is not a charge/);
    expect(run(lockedState([{ Date: null, Charge: c, Price: "1" }])).report.errors[PRICES]).toMatch(/no date; a locked year needs one/);
  });
});
