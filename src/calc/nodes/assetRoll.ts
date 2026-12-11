/**
 * Asset roll-forward (spec CALC-AST). Node "asset_roll": for every priced
 * version and financial year, each asset line's opening value, additions,
 * revaluation, depreciation, disposals and closing value ($000).
 *
 * Lines are the existing assets (the `assets` dataset, values at the start of
 * the first model year) and the capital plan (`capex`, one line per project,
 * asset class, pool and commissioning year). Rules:
 *   - Capex is added to the closing value of the year it is commissioned in.
 *     Setting `firstYearDepreciation` picks when depreciation starts: "next-year"
 *     (the year after commissioning, the default), "half-year" (half a year in
 *     the commissioning year) or "full-year" (a full year in the commissioning year).
 *   - Revalued classes are indexed by that year's CPI on the opening value, where
 *     revaluation applies to the line's pool that year (parameters "Revalue: <pool>",
 *     then "Revalue", then 1; 0 switches it off). Every priced version with a
 *     revalued line needs CPI for every model year: a gap is an error, never 0.
 *   - Straight line: value x (years depreciated this year) / remaining life at the
 *     start of the year, where value = opening + revaluation (+ additions in the
 *     commissioning year when it is depreciated); the last year takes what is left.
 *     Method "None" or no life: not depreciated.
 *   - An asset with a disposal date leaves at the end of that year at its
 *     remaining value (shown as Disposals).
 *   - Opening gross: the gross value in service at the start of the year: an existing
 *     asset's Cost (its opening book value if Cost is blank), capex from the year after
 *     it is commissioned, plus revaluations to date; a disposed asset leaves after its
 *     disposal year. Used by development-charge price profiles (CALC-PRC-009).
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { annuityClosing, annuityFactor, profileOptions, straightLine, tilted } from "../assetProfiles.js";
import { Decimal } from "../decimal.js";
import { parameterLookup, type Parameters } from "../parameters.js";
import { intSetting, stringSetting } from "../settings.js";
import { financialYearOf, fyLabel } from "../time.js";
import { ALL_YEARS, inputNodeId } from "./inputs.js";

export const ASSET_ROLL = "asset_roll";
const ZERO = new Decimal(0);
const HALF = new Decimal("0.5");
const ONE = new Decimal(1);

/** Values of the `firstYearDepreciation` setting. */
export const FIRST_YEAR_CONVENTIONS = ["next-year", "half-year", "full-year"] as const;
export type FirstYearConvention = (typeof FIRST_YEAR_CONVENTIONS)[number];

interface Line {
  version: string | null;
  asset: string;
  source: string;
  classGroup: string;
  assetClass: string;
  pool: string | null;
  opening: Decimal;
  /** Gross value at the start of the first model year (existing assets). */
  gross: Decimal;
  /** Remaining life at the start of `lifeFrom`; null = not depreciated. */
  life: number | null;
  /** First financial year depreciated. */
  lifeFrom: number;
  /** Years depreciated in `lifeFrom` (0.5 under the half-year convention, else 1). */
  firstFraction: Decimal;
  addedIn: number | null;
  added: Decimal;
  disposedIn: number | null;
  revalued: boolean;
}

/**
 * Whether revaluation applies to a pool in a version and year (spec CALC-AST-007): parameter
 * "Revalue: <pool>", otherwise "Revalue", otherwise yes. The value must be 1 (on) or 0 (off).
 */
export function revaluationApplies(params: Parameters, version: string, fy: string, pool: string | null): boolean {
  const name = pool !== null && params.get(version, fy, `Revalue: ${pool}`) !== undefined ? `Revalue: ${pool}` : "Revalue";
  const v = params.get(version, fy, name);
  if (v === undefined || v.equals(1)) return true;
  if (v.isZero()) return false;
  throw new Error(`parameters: ${name} for ${version}, ${fy} must be 1 (revalue) or 0 (do not revalue), got ${v.toString()}`);
}

const dec = (v: unknown) => (v === null || v === undefined || v === "" ? ZERO : new Decimal(String(v)));

export const assetRollNode: CalcNode = {
  id: ASSET_ROLL,
  version: 5,
  reads: {
    datasets: [],
    settings: ["firstFY", "lastFY", "yearEndMonth", "firstYearDepreciation"],
    nodes: [inputNodeId("assets"), inputNodeId("asset_classes"), inputNodeId("capex"), inputNodeId("parameters")],
  },
  run({ settings, nodes }) {
    const first = intSetting(settings, "firstFY");
    const last = intSetting(settings, "lastFY");
    const yem = intSetting(settings, "yearEndMonth");
    const convention = stringSetting(settings, "firstYearDepreciation") as FirstYearConvention;
    if (!FIRST_YEAR_CONVENTIONS.includes(convention)) {
      throw new Error(`Setting firstYearDepreciation must be one of ${FIRST_YEAR_CONVENTIONS.join(", ")}, got ${convention}`);
    }
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
    for (const p of nodes[inputNodeId("parameters")]!.rows) {
      if (String(p.Parameter).startsWith("Asset profile") && (p.FY ?? ALL_YEARS) !== ALL_YEARS) {
        throw new Error(`parameters: ${String(p.Parameter)} (${String(p.Version)}, ${String(p.FY)}) must be undated; asset profile options apply to every year`);
      }
    }
    const classes = new Map<string, { life: number | null; depreciates: boolean; revalued: boolean }>();
    for (const c of nodes[inputNodeId("asset_classes")]!.rows) {
      const life = c["Life years"] === null || c["Life years"] === undefined ? null : Number(c["Life years"]);
      classes.set(JSON.stringify([c["Class group"], c["Asset class"]]), {
        life,
        depreciates: String(c.Method ?? "") !== "None" && life !== null,
        revalued: String(c.Revalued ?? "").toUpperCase() === "Y",
      });
    }
    const classOf = (group: unknown, cls: unknown, who: string) => {
      const c = classes.get(JSON.stringify([group, cls]));
      if (!c) throw new Error(`asset_roll: ${who} has asset class ${String(group)} / ${String(cls)}, which is not in asset_classes`);
      return c;
    };
    const fyOf = (d: unknown) => (d === null || d === undefined || d === "" ? null : financialYearOf(String(d), yem));

    const lines: Line[] = [];
    for (const a of nodes[inputNodeId("assets")]!.rows) {
      const id = String(a["Asset ID"]);
      const c = classOf(a["Class group"], a["Asset class"], id);
      const remaining = a["Remaining life years"];
      lines.push({
        version: null,
        asset: id,
        source: "Existing",
        classGroup: String(a["Class group"]),
        assetClass: String(a["Asset class"]),
        pool: a.Pool === null || a.Pool === undefined ? null : String(a.Pool),
        opening: dec(a["Opening book value"]),
        gross: a.Cost === null || a.Cost === undefined || a.Cost === "" ? dec(a["Opening book value"]) : dec(a.Cost),
        life: c.depreciates && remaining !== null && remaining !== undefined ? Number(remaining) : null,
        lifeFrom: first,
        firstFraction: ONE,
        addedIn: null,
        added: ZERO,
        disposedIn: fyOf(a["Disposal date"]),
        revalued: c.revalued,
      });
    }
    // Capex: add up spend by version, project, class, pool and commissioning year.
    const capex = new Map<string, Line>();
    for (const r of nodes[inputNodeId("capex")]!.rows) {
      const version = String(r.Version);
      if (!params.versions.includes(version)) continue;
      const project = String(r.Project);
      const when = fyOf(r["Commissioning date"]);
      if (when === null) throw new Error(`asset_roll: ${project} (${version}) has no commissioning date`);
      if (when < first) throw new Error(`asset_roll: ${project} (${version}) is commissioned before FY${first}; list it in assets instead`);
      const c = classOf(r["Class group"], r["Asset class"], project);
      const key = JSON.stringify([version, project, r["Class group"], r["Asset class"], r.Pool ?? null, when]);
      const line = capex.get(key) ?? {
        version,
        asset: project,
        source: "Capital plan",
        classGroup: String(r["Class group"]),
        assetClass: String(r["Asset class"]),
        pool: r.Pool === null || r.Pool === undefined ? null : String(r.Pool),
        opening: ZERO,
        gross: ZERO,
        life: c.depreciates ? c.life : null,
        lifeFrom: convention === "next-year" ? when + 1 : when,
        firstFraction: convention === "half-year" ? HALF : ONE,
        addedIn: when,
        added: ZERO,
        disposedIn: null,
        revalued: c.revalued,
      };
      line.added = line.added.plus(dec(r.Amount));
      capex.set(key, line);
    }

    const rows: Table["rows"] = [];
    for (const version of params.versions) {
      const mine = [...lines, ...[...capex.values()].filter((l) => l.version === version)];
      if (mine.some((l) => l.revalued)) for (let fy = first; fy <= last; fy++) params.need(version, fyLabel(fy), "CPI");
      const revalues = (pool: string | null, fy: number) => revaluationApplies(params, version, fyLabel(fy), pool);
      const opts = profileOptions(params, version, ALL_YEARS);
      const cpiOf = (fy: number) => params.need(version, fyLabel(Math.min(fy, last)), "CPI");
      /** Growth of an indexed charge from year fy-1 to fy (CPI beyond the horizon holds the last model year's). */
      const step = (fy: number) => (opts.profile !== "Indexed" ? ZERO : opts.indexCpi ? cpiOf(fy) : opts.growth);
      for (const l of mine) {
        let opening = l.opening;
        // The same line under straight line, for "Carried forward".
        let slOpening = l.opening;
        // Remaining life at the start of the year being rolled.
        let remaining = l.life === null ? null : new Decimal(l.life);
        // A charge fixed in its first year (recut never): the charge a year and its index since then.
        let fixed: { charge: Decimal; index: Decimal } | null = null;
        const inScope = opts.profile !== "Straight" && (l.source === "Capital plan" || opts.existing);
        let gross = l.gross;
        for (let fy = first; fy <= last; fy++) {
          if (l.disposedIn !== null && fy > l.disposedIn) break;
          const additions = fy === l.addedIn ? l.added : ZERO;
          const revalue = l.revalued && revalues(l.pool, fy);
          const revaluation = revalue && !opening.isZero() ? opening.times(params.need(version, fyLabel(fy), "CPI")) : ZERO;
          const slRevaluation = revalue && !slOpening.isZero() ? slOpening.times(params.need(version, fyLabel(fy), "CPI")) : ZERO;
          let depreciation = ZERO;
          let slDepreciation = ZERO;
          if (remaining !== null && fy >= l.lifeFrom) {
            const years = fy === l.lifeFrom ? l.firstFraction : ONE;
            const counted = fy === l.addedIn ? additions : ZERO;
            const value = opening.plus(revaluation).plus(counted);
            slDepreciation = straightLine(slOpening.plus(slRevaluation).plus(counted), years, remaining);
            const profiled = inScope && remaining.gt(ZERO) && (opts.from === null || fy >= opts.from);
            if (!profiled || years.gte(remaining)) {
              depreciation = straightLine(value, years, remaining);
            } else if (opts.profile === "Tilted") {
              depreciation = tilted(value, years, remaining, opts.growth);
            } else {
              const r = params.need(version, fyLabel(fy), "WACC");
              const base = opening.plus(counted);
              let charge: Decimal;
              if (opts.recut || fixed === null) {
                charge = base.dividedBy(annuityFactor(remaining, years, r, (k) => step(fy + k)));
                if (!opts.recut) fixed = { charge, index: ONE };
              } else {
                fixed.index = fixed.index.times(ONE.plus(step(fy)));
                charge = fixed.charge.times(fixed.index);
              }
              depreciation = value.minus(annuityClosing(base, charge, years, r));
            }
            remaining = remaining.minus(years);
          }
          let closing = opening.plus(additions).plus(revaluation).minus(depreciation);
          const disposals = fy === l.disposedIn ? closing : ZERO;
          closing = closing.minus(disposals);
          let slClosing = slOpening.plus(additions).plus(slRevaluation).minus(slDepreciation);
          if (fy === l.disposedIn) slClosing = ZERO;
          const carried = closing.minus(slClosing);
          if (!(opening.isZero() && additions.isZero() && closing.isZero() && disposals.isZero() && carried.isZero() && gross.isZero())) {
            rows.push({
              Version: version,
              FY: fyLabel(fy),
              Asset: l.asset,
              Source: l.source,
              "Class group": l.classGroup,
              "Asset class": l.assetClass,
              Pool: l.pool,
              Opening: opening.toString(),
              Additions: additions.toString(),
              Revaluation: revaluation.toString(),
              Depreciation: depreciation.toString(),
              Disposals: disposals.toString(),
              Closing: closing.toString(),
              "Carried forward": carried.toString(),
              "Opening gross": gross.toString(),
            });
          }
          opening = closing;
          slOpening = slClosing;
          gross = gross.plus(additions).plus(revaluation);
        }
      }
    }
    const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
    return {
      name: ASSET_ROLL,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Asset", role: "dimension", type: "string" },
        { name: "Source", role: "attribute", type: "string" },
        { name: "Class group", role: "dimension", type: "string" },
        { name: "Asset class", role: "dimension", type: "string" },
        { name: "Pool", role: "attribute", type: "string" },
        money("Closing"),
        money("Opening"),
        money("Additions"),
        money("Revaluation"),
        money("Depreciation"),
        money("Disposals"),
        money("Carried forward"),
        money("Opening gross"),
      ],
      rows,
      hierarchies: [{ name: "Asset classes", levels: ["Class group", "Asset class"] }],
    };
  },
};
