/**
 * Southlake Regional: a fictional airport for demos and tests. Generated from a
 * fixed seed so it is the same on every run. No real airport's data is used.
 * Step 1 holds traffic only; step 2 adds capex, assets, opex and the rest.
 */
import type { ModelState } from "../contracts/state.js";

/** Mulberry32: small, fast, seeded random numbers. Only fixtures may use it; calc nodes may not. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Monthly seasonality, January first. A fixed table, not Math.cos, so every JavaScript engine agrees. */
const SEASON = [1.15, 1.13, 1.08, 1.0, 0.93, 0.87, 0.85, 0.87, 0.93, 1.0, 1.08, 1.13];

const AIRLINES = [
  { airline: "Airline A", unit: "Jet", group: "Domestic", base: 52000, growth: 0.03 },
  { airline: "Airline A", unit: "Jet", group: "International", base: 24000, growth: 0.04 },
  { airline: "Airline B", unit: "Jet", group: "Domestic", base: 31000, growth: 0.025 },
  { airline: "Regional C", unit: "Turboprop", group: "Domestic", base: 14000, growth: 0.02 },
] as const;

export function southlakeTraffic(seed = 2027): ModelState["datasets"][string] {
  const rand = seeded(seed);
  const rows = [];
  for (let y = 2026; y <= 2032; y++) {
    for (let m = 1; m <= 12; m++) {
      const season = SEASON[m - 1]!;
      for (const a of AIRLINES) {
        const years = y - 2026 + (m - 1) / 12;
        const noise = 0.95 + 0.1 * rand();
        const pax = Math.round(a.base * season * noise * (1 + a.growth) ** years);
        const date = `${y}-${String(m).padStart(2, "0")}-01`;
        rows.push({ Version: "Budget 2027", Date: date, Airline: a.airline, Unit: a.unit, Group: a.group, Passengers: pax });
      }
    }
  }
  return {
    name: "traffic",
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Date", role: "date", type: "date" },
      { name: "Airline", role: "dimension", type: "string" },
      { name: "Unit", role: "dimension", type: "string" },
      { name: "Group", role: "dimension", type: "string" },
      { name: "Passengers", role: "fact", type: "integer", unit: "passengers" },
    ],
    rows,
  };
}

export function southlakeState(): ModelState {
  return {
    datasets: { traffic: southlakeTraffic() },
    settings: { firstFY: 2028, lastFY: 2032, yearEndMonth: 6, trafficVersion: "Budget 2027" },
  };
}
