/**
 * Capex commissioning timing wash-up (spec CALC-WASH; reference
 * docs/reference/pricing-mechanics.md section 7). Node "washup": for each
 * priced version against its comparison base (the version that was priced,
 * as in `comparison`), the revenue the base would have earned had its major
 * projects been commissioned when this version commissions them, carried to
 * the start of the next pricing period at the WACC.
 *
 *   Main year     = a project's amount-weighted average commissioning year, rounded
 *   Move          = main year in this version - main year in the base
 *   Qualifies     = move of at least washupMinimumMove years either way, base
 *                   amount at least washupThreshold ($000), and no capex value
 *                   (Plan, Group, Stream, ...) listed in washupExcludedGroups
 *   Re-run        = the base's own chain (asset roll, allocation, building
 *                   blocks, prices) with each qualifying project's base capex
 *                   moved by its move: timing only, cost, volumes and opex unchanged
 *   Difference_fy = base revenue_fy - re-run revenue_fy     (positive: over-recovered, refund)
 *   Factor_fy     = (1 + r_fy)^0.5 x prod over later years of the period (1 + r_y)
 *   Carried_fy    = Difference_fy x Factor_fy, due at the start of the next period
 *
 * Attribution "Together" moves every qualifying project at once (Project
 * "All moved projects"); "One at a time" moves each alone, one row set per
 * project, ready for a chart with one bar per project (C14).
 */
import type { CalcNode, NodeInputs } from "../../contracts/node.js";
import type { SettingValue } from "../../contracts/state.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { intSetting, stringSetting } from "../settings.js";
import { financialYearOf, fyLabel } from "../time.js";
import { ALLOCATION, allocatedId, allocatedNode } from "./allocation.js";
import { ASSET_ROLL, assetRollNode } from "./assetRoll.js";
import { BUILDING_BLOCKS, buildingBlocks } from "./buildingBlocks.js";
import { CHARGE_VOLUMES } from "./chargeVolumes.js";
import { comparisonBases } from "./comparison.js";
import { inputNodeId } from "./inputs.js";
import { PERIODS, TIMING_SETTINGS } from "./periods.js";
import { makePricesNode, PAST_PRICES, PRICES } from "./prices.js";

export const WASHUP = "washup";
export const WASHUP_SETTINGS = ["washupThreshold", "washupMinimumMove", "washupExcludedGroups"] as const;
export const ALL_MOVED = "All moved projects";
const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HALF = new Decimal("0.5");
const CAPEX = inputNodeId("capex");
const PARAMS = inputNodeId("parameters");
/** Capex columns that never name a group. */
const NOT_GROUPS = new Set(["Version", "FY", "Project", "Amount", "Commissioning date"]);

export interface ProjectMove {
  project: string;
  pricedYear: number;
  outturnYear: number;
  move: number;
  amount: Decimal;
  status: "Washed up" | "Excluded group" | "Below threshold" | "Move too small";
}

function numberSetting(settings: Readonly<Record<string, SettingValue>>, key: string): Decimal {
  const v = settings[key];
  if (typeof v !== "number") throw new Error(`Setting ${key} must be a number, got ${String(v)}`);
  return new Decimal(String(v));
}

/** Projects of one version: amount, amount-weighted main commissioning year, and every text value (for group exclusion). */
function projectsOf(capex: Table, version: string, yem: number) {
  const out = new Map<string, { amount: Decimal; weighted: Decimal; years: number[]; texts: Set<string> }>();
  for (const r of capex.rows) {
    if (String(r.Version) !== version) continue;
    const project = String(r.Project);
    const date = r["Commissioning date"];
    if (date === null || date === undefined || date === "") throw new Error(`washup: ${project} (${version}) has no commissioning date`);
    const year = financialYearOf(String(date), yem);
    const amount = new Decimal(String(r.Amount ?? 0));
    const p = out.get(project) ?? { amount: ZERO, weighted: ZERO, years: [], texts: new Set<string>() };
    p.amount = p.amount.plus(amount);
    p.weighted = p.weighted.plus(amount.times(year));
    p.years.push(year);
    for (const c of capex.columns) if (!NOT_GROUPS.has(c.name) && r[c.name] !== null && r[c.name] !== undefined) p.texts.add(String(r[c.name]).trim().toLowerCase());
    out.set(project, p);
  }
  const main = new Map<string, { year: number; amount: Decimal; texts: Set<string> }>();
  for (const [project, p] of out) {
    // Amount-weighted average year, rounded half up; a project whose amounts add to zero or less takes the plain average.
    const avg = p.amount.gt(0) ? p.weighted.dividedBy(p.amount) : new Decimal(p.years.reduce((s, y) => s + y, 0)).dividedBy(p.years.length);
    main.set(project, { year: avg.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber(), amount: p.amount, texts: p.texts });
  }
  return main;
}

/** Each project whose main commissioning year differs between the priced base and the outturn version, with whether it qualifies. */
export function projectMoves(capex: Table, priced: string, outturn: string, settings: Readonly<Record<string, SettingValue>>): ProjectMove[] {
  const yem = intSetting(settings, "yearEndMonth");
  const threshold = numberSetting(settings, "washupThreshold");
  const minimum = intSetting(settings, "washupMinimumMove");
  const excluded = new Set(stringSetting(settings, "washupExcludedGroups").split(";").map((g) => g.trim().toLowerCase()).filter((g) => g !== ""));
  const base = projectsOf(capex, priced, yem);
  const now = projectsOf(capex, outturn, yem);
  const moves: ProjectMove[] = [];
  for (const project of [...base.keys()].sort()) {
    const b = base.get(project)!;
    const o = now.get(project);
    if (!o || o.year === b.year) continue; // not in the outturn plan: no timing to compare
    const move = o.year - b.year;
    const status = [...b.texts].some((t) => excluded.has(t)) ? "Excluded group" : b.amount.lt(threshold) ? "Below threshold" : Math.abs(move) < minimum ? "Move too small" : "Washed up";
    moves.push({ project, pricedYear: b.year, outturnYear: o.year, move, amount: b.amount, status });
  }
  return moves;
}

/** "2031-06-30" moved by n years (29 February becomes 28 February in a year that is not a leap year). */
function shiftDate(iso: string, years: number): string {
  const y = Number(iso.slice(0, 4)) + years;
  let rest = iso.slice(4);
  if (rest === "-02-29" && !((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0)) rest = "-02-28";
  return `${y}${rest}`;
}

/** The base's revenue by FY and charge, re-run with the given projects moved. */
function rerun(inputs: NodeInputs, priced: string, moved: ReadonlyMap<string, number>, pastPrices: boolean): Map<string, Decimal> {
  const { datasets, settings, nodes } = inputs;
  // Other revenue is netted off as in the base's building blocks when it is loaded (CALC-BB-002).
  const otherRevenue = nodes[allocatedId("other_revenue")] !== undefined;
  const capex = nodes[CAPEX]!;
  const params: Table = { ...nodes[PARAMS]!, rows: nodes[PARAMS]!.rows.filter((r) => String(r.Version) === priced) };
  const capexRows = capex.rows
    .filter((r) => String(r.Version) === priced)
    .map((r) => {
      const by = moved.get(String(r.Project));
      return by ? { ...r, "Commissioning date": shiftDate(String(r["Commissioning date"]), by) } : r;
    });
  const roll = assetRollNode.run({
    datasets: {},
    settings: { firstFY: settings.firstFY!, lastFY: settings.lastFY!, yearEndMonth: settings.yearEndMonth!, firstYearDepreciation: settings.firstYearDepreciation ?? "next-year" },
    nodes: { [inputNodeId("assets")]: nodes[inputNodeId("assets")]!, [inputNodeId("asset_classes")]: nodes[inputNodeId("asset_classes")]!, [CAPEX]: { ...capex, rows: capexRows }, [PARAMS]: params },
  });
  const allocated = allocatedNode(ASSET_ROLL, ASSET_ROLL).run({ datasets: {}, settings: {}, nodes: { [ASSET_ROLL]: roll, [ALLOCATION]: nodes[ALLOCATION]! } });
  const blocks = buildingBlocks(otherRevenue).run({
    datasets: {},
    settings: {},
    nodes: {
      [allocatedId("opex")]: nodes[allocatedId("opex")]!,
      [allocatedId(ASSET_ROLL)]: allocated,
      [PARAMS]: params,
      timegrid: nodes.timegrid!,
      ...(otherRevenue ? { [allocatedId("other_revenue")]: nodes[allocatedId("other_revenue")]! } : {}),
    },
  });
  const prices = makePricesNode(pastPrices).run({
    datasets: { charges: datasets.charges! },
    settings: Object.fromEntries(["priceEscalation", "firstFY", "lastFY", ...TIMING_SETTINGS].filter((k) => settings[k] !== undefined).map((k) => [k, settings[k]!])),
    nodes: {
      [BUILDING_BLOCKS]: blocks,
      [CHARGE_VOLUMES]: nodes[CHARGE_VOLUMES]!,
      [PERIODS]: nodes[PERIODS]!,
      [PARAMS]: params,
      ...(pastPrices ? { [inputNodeId(PAST_PRICES)]: nodes[inputNodeId(PAST_PRICES)]! } : {}),
    },
  });
  const out = new Map<string, Decimal>();
  for (const r of prices.rows) out.set(JSON.stringify([String(r.FY), String(r.Charge)]), new Decimal(String(r.Revenue)));
  return out;
}

/** The wash-up rows for the given (outturn version, priced base) pairs. */
export function washUp(inputs: NodeInputs, pairs: readonly (readonly [string, string])[], pastPrices: boolean): Table {
  const { nodes, settings } = inputs;
  const params = parameterLookup(nodes[PARAMS]!);
  const rows: Table["rows"] = [];
  for (const [outturn, priced] of pairs) {
    const base = nodes[PRICES]!.rows.filter((r) => String(r.Version) === priced);
    const moves = projectMoves(nodes[CAPEX]!, priced, outturn, settings).filter((m) => m.status === "Washed up");
    // The years of each pricing period the base is priced on: the global periods and any charge's own (CALC-PRC-008).
    const periods = new Map<string, string[]>();
    for (const r of base) {
      const years = periods.get(String(r.Period)) ?? [];
      if (!years.includes(String(r.FY))) years.push(String(r.FY));
      periods.set(String(r.Period), years);
    }
    for (const years of periods.values()) years.sort();
    // Carry factor of each year to the start of the year after its period ends, by period and year.
    const factor = new Map<string, Decimal>();
    for (const [period, years] of periods) {
      let later = ONE;
      for (const fy of [...years].reverse()) {
        const growth = ONE.plus(params.need(priced, fy, "WACC"));
        factor.set(JSON.stringify([period, fy]), growth.pow(HALF).times(later));
        later = later.times(growth);
      }
    }
    const nextStart = (period: string) => {
      const years = periods.get(period)!;
      return fyLabel(Number(years[years.length - 1]!.slice(2)) + 1);
    };
    const sets: { attribution: string; project: string; move: ProjectMove | null; revenue: Map<string, Decimal> | null }[] = [];
    const together = moves.length ? rerun(inputs, priced, new Map(moves.map((m) => [m.project, m.move])), pastPrices) : null;
    sets.push({ attribution: "Together", project: ALL_MOVED, move: null, revenue: together });
    for (const m of moves) {
      sets.push({ attribution: "One at a time", project: m.project, move: m, revenue: moves.length === 1 ? together : rerun(inputs, priced, new Map([[m.project, m.move]]), pastPrices) });
    }
    for (const set of sets) {
      for (const r of base) {
        const fy = String(r.FY);
        const pricedRevenue = new Decimal(String(r.Revenue));
        const washed = set.revenue ? set.revenue.get(JSON.stringify([fy, String(r.Charge)])) ?? ZERO : pricedRevenue;
        const difference = pricedRevenue.minus(washed);
        const f = factor.get(JSON.stringify([String(r.Period), fy]))!;
        const carried = difference.times(f);
        rows.push({
          Version: outturn,
          "Base version": priced,
          Period: String(r.Period),
          Attribution: set.attribution,
          Project: set.project,
          FY: fy,
          Charge: String(r.Charge),
          "End point": r.Recovers ?? null,
          "Priced year": set.move ? fyLabel(set.move.pricedYear) : null,
          "Outturn year": set.move ? fyLabel(set.move.outturnYear) : null,
          Move: set.move ? set.move.move : null,
          "Priced revenue": pricedRevenue.toString(),
          "Washed-up revenue": washed.toString(),
          Difference: difference.toString(),
          "Carry factor": f.toString(),
          "Carried to next period": carried.toString(),
          "Due from": nextStart(String(r.Period)),
          Direction: carried.isZero() ? "None" : carried.isPositive() ? "Refund" : "Recover",
        });
      }
    }
  }
  const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
  return {
    name: WASHUP,
    columns: [
      { name: "Version", role: "dimension", type: "string" },
      { name: "Base version", role: "attribute", type: "string" },
      { name: "Period", role: "dimension", type: "string" },
      { name: "Attribution", role: "dimension", type: "string" },
      { name: "Project", role: "dimension", type: "string" },
      { name: "FY", role: "dimension", type: "string" },
      { name: "Charge", role: "dimension", type: "string" },
      { name: "End point", role: "attribute", type: "string" },
      { name: "Priced year", role: "attribute", type: "string" },
      { name: "Outturn year", role: "attribute", type: "string" },
      { name: "Move", role: "fact", type: "integer", unit: "years" },
      money("Priced revenue"),
      money("Washed-up revenue"),
      money("Difference"),
      { name: "Carry factor", role: "fact", type: "decimal", unit: "factor" },
      money("Carried to next period"),
      { name: "Due from", role: "attribute", type: "string" },
      { name: "Direction", role: "attribute", type: "string" },
    ],
    rows,
  };
}

/** The wash-up node: every priced version against its comparison base. With `pastPrices` the re-runs keep the base's locked years. */
export function makeWashupNode(pastPrices: boolean, otherRevenue = false): CalcNode {
  return {
    id: WASHUP,
    version: 2,
    reads: {
      datasets: ["charges", "versions"],
      settings: ["firstFY", "lastFY", "priceEscalation", "firstYearDepreciation", ...TIMING_SETTINGS, ...WASHUP_SETTINGS],
      nodes: [
        inputNodeId("assets"),
        inputNodeId("asset_classes"),
        CAPEX,
        PARAMS,
        ALLOCATION,
        allocatedId("opex"),
        "timegrid",
        CHARGE_VOLUMES,
        PERIODS,
        PRICES,
        ...(pastPrices ? [inputNodeId(PAST_PRICES)] : []),
        ...(otherRevenue ? [allocatedId("other_revenue")] : []),
      ],
    },
    run(inputs) {
      const priced = [...new Set(inputs.nodes[PRICES]!.rows.map((r) => String(r.Version)))];
      return washUp(inputs, comparisonBases(inputs.datasets.versions!, priced), pastPrices);
    },
  };
}
