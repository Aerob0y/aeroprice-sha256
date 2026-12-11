# Graphing: catalogue of charts to add

_Written 2026-12-10 from a review of the older Python engine (the `Pricing` repo: explorer, Excel chart pack, scenario
viewer, ComCom view) and the two client data repos built on it (their decks, packs and explorers). Ideas only: no
client numbers, names or projects are carried over. Examples use Southlake Regional._

This is a reference for threads and agents building charts in aeroprice. Each entry is a spec to build from. When you
build one, copy its proposed requirement lines into `docs/modules/graphing/spec.md` (renumbered to the next free
`GRA-` id), add the tests that cover them, and tick it off in the index below. Nothing here is a requirement until it
is in `spec.md`.

## How to read an entry

- **Shows**: the question the chart answers, in one line.
- **Data**: the result node and columns in aeroprice that feed it (see `src/calc/nodes/`). `$000` facts are shown in $m.
- **Form**: chart type, axes, series, colours.
- **Rules**: proposed SHALL lines (ids are placeholders, `GRC-nn`).
- **Needs**: what must exist first. "Now" means the step 4 results already hold the data.
- **Source**: where the idea came from, so a builder can look at a working example.

"Priced end points" below means the end points recovered by at least one charge in `charges.csv` (Southlake: the
passenger and landing end points; not Commercial). "Baseline" means a second version chosen for comparison
(Southlake: `Base` against `Board`, `Washup` or `High pax`).

## Index

| # | Chart | Group | Needs | Priority | Issue |
| --- | --- | --- | --- | --- | --- |
| [C01](#c01-price-per-unit-over-time) | Price per unit over time | Prices | Now | High | #42 |
| [C02](#c02-average-price-per-passenger) | Average price per passenger | Prices | Now | High | #42 |
| [C03](#c03-whats-in-the-price) | What's in the price | Prices | Built (GRA-018, CALC-BUP-001) | High | #43 |
| [C04](#c04-required-revenue-by-building-block) | Required revenue by building block | Required revenue | Now | High | #44 |
| [C05](#c05-price-bridge-between-two-versions) | Price bridge between two versions | Prices | Built (GRA-PRICE-004, GRA-PRICE-005, ENG-019) | High | #46 |
| [C06](#c06-capex-against-passengers) | Capex against passengers | Prices | Built (GRA-PRICE-006) | Medium | #46 |
| [C07](#c07-traffic-forecasts-compared) | Traffic forecasts compared | Volumes | Now | High | #4 |
| [C08](#c08-change-from-baseline-by-category) | Change from baseline by category | Any | Now | Medium | #47 |
| [C09](#c09-priced-opex-by-group-with-drill-down) | Priced opex by group, with drill-down | Opex | Now | High | #48 |
| [C10](#c10-priced-share-of-opex) | Priced share of opex | Opex | Now | Medium | #48 |
| [C11](#c11-opex-per-passenger-nominal-and-real) | Opex per passenger, nominal and real | Opex | Now | Medium | #48 |
| [C12](#c12-capex-by-project-with-call-outs) | Capex by project, with call-outs | Capex | Now | High | #49 |
| [C13](#c13-largest-projects) | Largest projects | Capex | Now | Medium | #49 |
| [C14](#c14-capex-moved-between-versions) | Capex moved between versions | Capex | Built (GRA-CAPEX-005, GRA-CAPEX-006) | High | #50 |
| [C15](#c15-asset-base-roll-forward) | Asset base roll-forward | Assets | Now | High | #51 |
| [C16](#c16-asset-base-by-class) | Asset base by class | Assets | Now | Medium | #51 |
| [C17](#c17-where-each-pool-sends-its-costs) | Where each pool sends its costs | Allocation | Now | High | #52 |
| [C18](#c18-priced-share-by-pool-over-time) | Priced share by pool over time | Allocation | Now | Medium | #52 |
| [C19](#c19-how-much-each-pool-carries) | How much each pool carries | Allocation | Now | Low | #52 |
| [C20](#c20-wacc-and-cpi-over-time) | WACC and CPI over time | Parameters | Now | Low | #9 (built for parameters with dated values: GRA-017) |
| [C21](#c21-one-asset-under-each-capital-charge-profile) | One asset under each capital-charge profile | Depreciation | Step 5 tilt switches | Medium | #32 |
| [C22](#c22-options-side-by-side) | Options side by side | Depreciation | Step 5 tilt switches | High | #13 |
| [C23](#c23-balance-carried-forward) | Balance carried forward | Depreciation / price path | Built for the price path (GRA-019, CALC-PATH-002); tilt half waits for step 5 tilt switches | Medium | #33 |
| [C24](#c24-irr-against-wacc) | IRR against WACC | ComCom | Step 6 | High | #21 |
| [C25](#c25-chart-options-filter-and-compare) | Chart options: filter and compare | Every chart | Now | High | #41 |
| [C26](#c26-download-image) | Download image | Every chart | Now | High | #7 (built: GRA-016) |

Left out on purpose: interest-rate history (needs an outside data file), the formula-map picture and model-flow
diagrams (a separate feature, not a chart), the 2x2 slot picker itself (a UI layout, see C00 below), and client-only
slides (key-project timing tables, set-price history from a past determination).

## C00. Rules every chart follows

Issues: #40 (filled negatives, colours, baseline) and #11 (units).

These come from the older engine's chart-formatting rules and its explorer. Some are already in the graphing overview;
the rest are proposed.

- Arial, no gridlines, legend below the plot, chart title clear of the plot (already in the overview).
- **Negative bars filled.** A negative bar has the same fill as a positive one in its series (Excel's "invert if
  negative" off in any xlsx export).
- **Gap between bars about 20% of the bar width** on time-series bars, so a ten-year stack reads as one block.
- **Colour follows the thing, not its position.** Within one chart a series keeps its colour when a filter removes
  others. Fixed colours for the class groups (Airfield, Terminal, Landside, Utilities, Corporate, Commercial) so they
  match across every chart.
- **Baseline convention.** When a chart compares to a baseline version, the baseline is the same colour, dashed and
  thinner, and is left out of the legend (the subtitle says "Dashed: baseline").
- **Units that stay readable.** Money in $m, falling to $k then $ for small values; prices in $ falling to cents;
  rates in % with enough decimals that nothing shows as 0.0%. An axis keeps one unit, chosen from its largest tick.
- **"Other" folding.** At most eight series; the smallest by total size fold into "Other" in a neutral grey (already
  in the overview for the ninth and beyond).
- **A subtitle under every title** saying the unit, the scope (all end points or priced only) and what dashed or
  hatched means.
- **Charts are named by what they show** ("What's being built", "What drives the price"), not by the table they read.

Proposed rules:

- GRC-00a A bar chart SHALL draw negative values with the series' own fill, and an xlsx export SHALL set
  invert-if-negative off on every bar series.
- GRC-00b A series SHALL keep the same colour in a chart when filters add or remove other series; the class groups
  SHALL have fixed colours.
- GRC-00c A baseline series SHALL be drawn dashed in its series' colour and SHALL NOT appear in the legend.

---

## Prices

### C01. Price per unit over time

- **Shows**: each charge's price each year, against the baseline.
- **Data**: `prices`: `Price` by `FY` and `Charge`, for the chosen version and the baseline.
- **Form**: line chart, one line per charge, x = FY. Baseline lines dashed (C00). Y axis does not start at zero.
  Vertical bands or tick marks at pricing-period boundaries (`periods.Period`) so a reset is visible.
- **Rules**:
  - GRC-01a The chart SHALL show one line per charge of `prices.Price` by FY for the chosen version, and the same
    charge in the baseline version dashed when a baseline is chosen.
  - GRC-01b Period boundaries SHALL be marked at the first year of each pricing period.
- **Needs**: Now. A version picker for the baseline.
- **Source**: older explorer "Price per passenger" (`pricing/explorer_graphs.js`, id `pax`); a client explorer's
  "Passenger charges over time".

### C02. Average price per passenger

- **Shows**: one number for "what a passenger pays", the passenger charges weighted by their passengers.
- **Data**: `prices` rows whose `Basis` is Passengers: sum(`Revenue`) / sum(`Volume`) by FY.
- **Form**: single line, this version solid, baseline dashed; data labels on the first year of each period.
- **Rules**:
  - GRC-02a The average price per passenger SHALL be the sum of revenue over the sum of volume across all charges with
    basis Passengers, by FY, computed with exact decimals.
- **Needs**: Now. This is a graphing-side ratio of two sums; if the module rule "no model values beyond sums and
  filters" is kept strictly, add a small `average_price` calc node instead and chart that.
- **Source**: older explorer `pax_average`; client deck "Prices by category" and summary slides.

### C03. What's in the price

- **Shows**: how a charge's price splits into opex, depreciation, return on capital, tax, less revaluation.
- **Data**: `prices` (`Price`, `Recovers`) and `building_blocks` for the end point it recovers: the price times each
  block over that end point's `Revenue requirement`. Revaluation is negative.
- **Form**: stacked bars by FY for one charge (picker), blocks in a fixed order (Opex, Depreciation, Return on
  capital, Tax, Revaluation below zero). A line for the price itself on top, which equals the stack's sum.
  Alternative form: one stacked bar per charge for a chosen year.
- **Rules**:
  - GRC-03a Each block's part of a price SHALL be the price times the block's share of the end point's revenue
    requirement in that year, so the parts add to the price exactly.
  - GRC-03b Revaluation SHALL be drawn below zero.
- **Needs**: Now, but the split is a model value: add a `price_build_up` calc node (pure, `Decimal`) and chart it.
  Note: within a period the price is smoothed, so the split uses that year's requirement mix; say so in the subtitle.
- **Source**: a client explorer's "charge by till" (a unit charge stacked by the tills that make it up) combined with
  the older explorer's "Required revenue: what drives it".

### C04. Required revenue by building block

- **Shows**: what the revenue requirement is made of each year, for the priced end points.
- **Data**: `building_blocks`: `Opex`, `Depreciation`, `Return on capital`, `Tax`, `Revaluation` (negative) by FY,
  summed over priced end points (filter on `End point`). Drill to one end point.
- **Form**: stacked bars by FY; revaluation below zero; a line for `Revenue requirement` over the top; baseline
  requirement as a dashed line.
- **Rules**:
  - GRC-04a The stacked blocks SHALL add to the revenue requirement of the same rows exactly.
  - GRC-04b Choosing an end point SHALL filter the chart to that end point.
- **Needs**: Now. The older engine also split required revenue into "opex / new capex / existing assets" by re-running
  without each; that is a later variant needing re-pricing runs (see C05).
- **Source**: older explorer `req_split`; client deck "Required revenue: what drives it".

### C05. Price bridge between two versions

- **Shows**: why the price moved from version A to version B, one cause at a time.
- **Data**: a sequence of runs that swap one input dataset at a time from A to B, in a fixed order: allocation,
  timing (periods and parameters), capex and assets, traffic, opex. Each step's value is the change in the chosen
  price (or average price per passenger) for a chosen year. The last bar is B.
- **Form**: waterfall: first and last bars are totals (dark), rises one colour, falls another, floating on an
  invisible base; data labels with sign (+$0.40, -$0.15); no legend. One waterfall per charge, or the average.
- **Rules**:
  - GRC-05a The steps SHALL add from A's price to B's price exactly.
  - GRC-05b The order of steps SHALL be fixed and shown on the axis, because the size of each step depends on the order.
  - GRC-05c A step with no change SHALL still be shown, at zero.
- **Needs**: an engine-core feature to run the model on a mixed state (dataset X from version B, the rest from A).
  Add that as a contract change first; the chart is simple once the runs exist.
- **Source**: client pack "Ordered price drivers" sheet and deck `price_waterfall` / `waterfall` (stacked column
  with invisible base).

### C06. Capex against passengers

- **Shows**: whether a price change comes from the capital plan or the traffic forecast.
- **Data**: four runs: {this capex, baseline capex} x {this traffic, baseline traffic}; average price per passenger
  (C02) for each.
- **Form**: four lines: this capex solid, baseline capex grey; this traffic solid, baseline traffic dashed. A small
  table under it with the passenger effect and the capex effect for the first year of each period.
- **Rules**:
  - GRC-06a The passenger effect SHALL be (this capex, this traffic) less (this capex, baseline traffic); the capex
    effect SHALL be (this capex, this traffic) less (baseline capex, this traffic).
- **Needs**: same mixed-state runs as C05. Southlake: `Board` (capex up) against `High pax`.
- **Source**: older explorer `capex_pax`; client deck "Capex and passengers".

## Volumes

### C07. Traffic forecasts compared

- **Shows**: every loaded traffic forecast on one chart, the chosen one stand out.
- **Data**: `volumes` (or `input:traffic` resolved per version): `Passengers` by FY and version; optionally by Market
  and Aircraft. Also Movements and MCTOW with a measure picker.
- **Form**: line per version; the chosen version thick and solid, the rest thin and dashed. A "by category" variant
  draws one colour per market/aircraft and one dash style per version.
- **Rules**:
  - GRC-07a The chart SHALL draw one line per version that has traffic, with the chosen version solid and the others
    dashed.
- **Needs**: Now (versions already resolve with inheritance).
- **Source**: older explorer `forecasts`, `forecasts_by_unit`; Excel pack "Total passengers by pricing-units forecast".

### C08. Change from baseline by category

- **Shows**: how much each category moved from the baseline, year by year, up or down.
- **Data**: any measure and series column, this version less the baseline (e.g. passengers by market, opex by
  division, capex by group).
- **Form**: clustered bars by FY, one bar per category, negatives filled (C00). A zero line.
- **Rules**:
  - GRC-08a A "change from baseline" chart SHALL show, for each category and year, this version's sum less the
    baseline's sum, with a category missing from one side counted as zero.
- **Needs**: Now. Best built as a chart-spec option (`compare: {baseline: version, mode: "difference"}`) so any
  chart can use it, rather than a one-off chart.
- **Source**: client pack "Passenger change" and "Aero opex change by group" charts.

## Opex

### C09. Priced opex by group, with drill-down

- **Shows**: the opex that ends up in prices, by division, and what is inside each division.
- **Data**: `allocated:opex`: `Amount` by FY and `Division`, filtered to priced end points; drill
  Division > Department > Cost centre (existing hierarchy).
- **Form**: stacked bars by FY; click a bar to drill one level; click the background to go back. A toggle between
  "all opex" (`input:opex`) and "priced opex".
- **Rules**:
  - GRC-09a With "priced" chosen, the chart SHALL sum only allocated opex whose end point is recovered by a charge.
- **Needs**: Now. Uses GRA-002 drill-down; adds the priced-end-point filter.
- **Source**: older explorer `opex_groups`, `opex_aero`, `opex_aero_drill`.

### C10. Priced share of opex

- **Shows**: what share of each division's opex goes into prices, and whether it drifts.
- **Data**: `allocated:opex` priced / `input:opex` total, by FY and Division.
- **Form**: line per division, y in %.
- **Rules**:
  - GRC-10a The share SHALL be priced allocated opex over total opex for the same division and year; a year with no
    opex SHALL show a gap, not zero.
- **Needs**: Now (ratio: same note as C02 on where it is computed).
- **Source**: older explorer `opex_split`.

### C11. Opex per passenger, nominal and real

- **Shows**: whether priced opex is growing faster than traffic and inflation.
- **Data**: priced opex (C09) by FY; passengers (`volumes`); CPI from `parameters`, compounded from the first year.
- **Form**: three lines: opex per passenger (nominal, $), opex per passenger in first-year dollars (dashed), and on a
  right axis total priced opex in first-year dollars ($m).
- **Rules**:
  - GRC-11a Real values SHALL divide by the CPI index, which is 1 in the first year shown and multiplies by (1 + CPI)
    each year after.
- **Needs**: Now; the CPI index belongs in a calc node, not the chart.
- **Source**: older explorer `opex_index`; Excel pack "Aero opex by group per passenger".

## Capex

### C12. Capex by project, with call-outs

- **Shows**: what is being built and when, naming the big projects.
- **Data**: `input:capex` (resolved version): `Amount` by commissioning FY, `Group`, `Project`. Optional "priced
  share" variant from the allocated capex.
- **Form**: wide stacked bars by FY. A project is "major" if flagged or its total over the years shown is at least a
  threshold (default $5m); each major project is its own segment in its group's colour, with its name written inside
  when it fits (white on dark fills, dark on light). The rest of each group is one hatched segment ("Terminal other").
  Segments ordered by group, then major before minor, then size. Legend lists groups plus "Hatched: smaller projects".
  Only the years with capex are shown, so bars are wide enough for names. Baseline total as a dashed line.
- **Rules**:
  - GRC-12a A project SHALL be drawn on its own when its total over the years shown is at least the threshold, and
    otherwise SHALL be added into its group's hatched segment.
  - GRC-12b The segments of a year SHALL add to that year's capex exactly.
  - GRC-12c A segment's label SHALL be drawn only when it fits inside the segment.
- **Needs**: Now. Needs a `Call out` attribute on capex (optional column) and a hatch pattern in ECharts
  (`decal`).
- **Source**: older explorer `capex_stack` / `capexByProject`; client deck `capex_by_project`; Excel pack project chart.

### C13. Largest projects

- **Shows**: the top projects by total cost over the years shown, and how much of each is priced.
- **Data**: `input:capex` and `allocated:capex`, summed over the years shown, by `Project`.
- **Form**: horizontal bars, top 12, two bars per project (total, priced share); long names cut with an ellipsis.
- **Rules**:
  - GRC-13a Projects SHALL be sorted by total over the years shown, largest first, and limited to twelve.
- **Needs**: Now.
- **Source**: older explorer `capex_projects`.

### C14. Capex moved between versions

- **Shows**: which projects changed between two capital plans, by how much, and in which direction; the "wash-up" view.
- **Data**: `input:capex` for this version and the baseline: per project, the change in amount over the years shown
  (or the change in present value at the WACC to a chosen year, for a wash-up).
- **Form**: vertical bars, one per project with a change above a small threshold, sorted from most negative to most
  positive, rises one colour and falls another, a dark total bar at the end. Tick labels at the bottom so negative bars
  do not hide them.
- **Rules**:
  - GRC-14a Each project's bar SHALL be this version's amount less the baseline's; the total bar SHALL equal the sum
    of all projects including those below the threshold.
  - GRC-14b With "value at year" chosen, each flow SHALL be carried to that year at the WACC with the model's cash-flow
    timing.
- **Needs**: Now for the plain difference; the present-value variant needs a small calc node. Southlake: `Washup`
  against `Board` (terminal stage 2 one year later).
- **Source**: client deck "Wash-up" slide; client pack capital plan comparison (plan as sent against the latest plan)
  and key projects sheet.

## Assets

### C15. Asset base roll-forward

- **Shows**: why the asset base moves each year.
- **Data**: `asset_roll`: `Additions`, `Revaluation` (up), `Depreciation`, `Disposals` (down) by FY, and `Closing`;
  priced share from the allocated asset roll (CALC-ALLOC-005). Baseline closing as a dashed line.
- **Form**: stacked bars around zero (additions and revaluation above, depreciation and disposals below) with the
  closing value as a line on the same axis (or a right axis if the scale differs by more than 5x).
- **Rules**:
  - GRC-15a Opening + additions + revaluation - depreciation - disposals SHALL equal closing for every year shown
    (a chart check of CALC-AST-004).
- **Needs**: Now.
- **Source**: older explorer `rab_roll`; client deck "Capital plan and RAB" roll chart.

### C16. Asset base by class

- **Shows**: what the asset base is made of, and how new capex grows within it.
- **Data**: `asset_roll`: `Closing` by FY and `Class group` > `Asset class` (existing hierarchy); priced share
  variant. A toggle to show new capex as its own class (`Source` = capex) or within its class.
- **Form**: stacked bars, class-group colours, drill to asset class; at most eight series then "Other".
- **Rules**:
  - GRC-16a With "new capex separate" on, rows from capex SHALL be one series named "New capex" whatever their class.
- **Needs**: Now.
- **Source**: older explorer `rab_class`; client deck "RAB by asset class"; Excel pack "Pricing assets over time".

## Allocation

### C17. Where each pool sends its costs

- **Shows**: for one year, how each pool splits between end points.
- **Data**: `allocation`: `Share` by `Pool` and `End point` for the chosen version and year.
- **Form**: horizontal 100% stacked bars, one per pool; end points coloured, non-priced end points (Commercial) in grey
  so the priced share stands out. Click a segment to see the route (Step 1..N) in a tooltip.
- **Rules**:
  - GRC-17a Each pool's bar SHALL add to 100%.
- **Needs**: Now. A year picker.
- **Source**: older explorer `alloc_split`.

### C18. Priced share by pool over time

- **Shows**: how much of each pool reaches prices, and whether that drifts year to year.
- **Data**: `allocation`: sum of `Share` to priced end points, by Pool and FY. Variant: share to a chosen group of end
  points (e.g. the three scheduled passenger end points).
- **Form**: line per pool, y in %.
- **Rules**:
  - GRC-18a The priced share SHALL be the sum of the pool's shares to end points recovered by a charge.
- **Needs**: Now.
- **Source**: older explorer `alloc_aero`, `alloc_sched`.

### C19. How much each pool carries

- **Shows**: which pools matter: the opex and asset value that flow through each.
- **Data**: `allocated:opex` `Amount` and allocated `asset_roll` `Closing` by Pool, for a chosen year.
- **Form**: horizontal clustered bars, two per pool (opex, closing asset value), $m, sorted by total.
- **Needs**: Now.
- **Source**: older explorer `alloc_use`.

## Parameters

### C20. WACC and CPI over time

- **Shows**: the rates the price rests on, by version.
- **Data**: `parameters` for WACC, CPI and Tax rate by FY and version (CALC-PAR-001 resolution).
- **Form**: line per version for the chosen parameter, y in %; the chosen version solid, others dashed.
- **Needs**: Now. Market interest rates (swap curves) were shown in the older pack from an outside file; leave that
  out unless a reference dataset is added.
- **Source**: older explorer `wacc`; Excel pack "Interest rates and annual WACC".

## Depreciation and price path (step 5)

### C21. One asset under each capital-charge profile

- **Shows**: in plain terms, what each depreciation option does to a single asset's charge and value.
- **Data**: a teaching calc: a $100 asset, chosen life (default 30), this version's WACC, run through each profile
  (straight line, depreciation-only tilt by CPI, level charge, indexed charge). Charge = depreciation + return.
- **Form**: two charts side by side: charge per year (lines) and value left (lines); x = "Year 1..N". A table under it
  with opening value, return, depreciation, charge and closing for the chosen profile.
- **Rules**:
  - GRC-21a Under every profile the present value of the charges at the WACC SHALL equal the asset's cost.
- **Needs**: the step 5 tilt switches (the profiles must be the engine's own, not a copy).
- **Source**: older explorer `one_asset`, `one_asset_value` and its workings table.

### C22. Options side by side

- **Shows**: this run's prices, revenue and asset base under every depreciation option at once.
- **Data**: one run per option (switch on each in turn); average price per passenger (C02), revenue, priced closing
  asset value.
- **Form**: three small line charts (price, revenue, asset base); straight line dashed as the reference.
- **Rules**:
  - GRC-22a Each option's line SHALL come from a full run with only that switch changed.
- **Needs**: step 5 switches and mixed-state runs (C05).
- **Source**: older explorer group "9. Options side by side"; client deck "Price tilted with passengers".

### C23. Balance carried forward

- **Shows**: what a tilt or an agreed price path has not yet recovered, growing at the WACC, and when it unwinds.
- **Data**: the step 5 result: the difference between this run's asset base and the straight-line asset base (tilt),
  or the price path balance by end point (agreed path).
- **Form**: bars by FY (stacked by end point for a path), with the straight-line asset base as a line.
- **Rules**:
  - GRC-23a The balance SHALL be zero at the end of the asset's life (tilt) or the end of the path (agreed path).
- **Needs**: step 5.
- **Source**: older explorer `carried`, `path_balance`, `new_asset_balance`; client deck "Price tilted with
  passengers".

## Regulatory check (step 6)

### C24. IRR against WACC

- **Shows**: that the prices earn exactly the WACC over each pricing period, on each timing basis.
- **Data**: the step 6 ComCom view: post-tax IRR by period on four bases (engine timing, regulator cash flows
  mid-year, regulator dates with revenue at 182 days, regulator default dates), and the WACC.
- **Form**: clustered bars per period (one bar per basis), WACC as a horizontal reference line, data labels to 3
  decimals in %. A bar that misses the WACC by more than 0.01 points is highlighted.
- **Rules**:
  - GRC-24a The engine-timing IRR SHALL equal the WACC to 0.001 percentage points for every period.
- **Needs**: step 6.
- **Source**: older engine `pricing/comcom.py` and `docs/plans/comcom-view.md` (a table there; a chart is new).

## Every chart: filter and download

These two come from the CSV charts site (csv.co.nz/nz), not the older engine. Michael asked for charts to filter and
download the way those do.

### C25. Chart options: filter and compare

- **Shows**: the same chart, narrowed to what the reader wants, without opening the chart builder.
- **Form**: a "Chart options" panel above each chart (open by default on wide screens, closed on phones), holding:
  - **Series picker**: a drop-down button "Series: <first> ▾" with a tick box per series, up to 7 ticked; at least one
    always stays ticked (its box disabled). The first ticked series sets the left axis; a series in another unit goes
    on a right axis, each axis titled with its unit and coloured like its first line.
  - **Version picker**: the same pattern for versions (with #4: one series per version, never summed).
  - **Years**: from and to financial year, and a range slider under the x axis; zoom by drag stays.
  - **Show as index from**: a tick box and a year; when on, every series is divided by its value in that year (=100).
  - **Today's dollars**: a tick box that divides money by the CPI index (C11's index; first year shown = 1).
  - **Axis range**: Auto, or start at zero.
  - **Show legend**: a tick box.
  - **Compare**: opens a second copy of the chart beside the first with its own options; "Link years" keeps their
    year ranges together.
  - The panel's summary line names the current pick ("Chart options: Base, Board · FY2027-FY2035").
- **Rules**:
  - GRC-25a The series picker SHALL keep at least one series ticked and at most seven.
  - GRC-25b "Show as index from" SHALL divide each series by its own value in the chosen year, and a series with no
    value or zero in that year SHALL be left out with a note.
  - GRC-25c The chosen options SHALL be saved with the chart (ChartSpec) and in the page address, so a link or saved
    file opens the chart as it was.
- **Needs**: Now. Contract change to `ChartSpec` (filters exist; add years, index year, real, axis, legend). Index and
  today's dollars are display transforms of the chart's own sums; the CPI index comes from a calc node.
- **Source**: csv.co.nz/nz chart options (`pick.js`, `index_compare.js`).

### C26. Download image

- **Shows**: a picture of the chart ready for a slide, report or post, that says what it is without the app around it.
- **Form**: a "Download image" button under each chart that opens a small form:
  - **Format**: PNG or SVG.
  - **Size**: 1600 × 900 (slides), 1200 × 750 (chart library), 800 × 600 (article 4:3), 900 × 600 (article 3:2),
    1200 × 1200 (square), 1200 × 627 (landscape post), or Custom (width and height, 100 to 8000 px).
  - **Sharpness**: 1×, 2× (default), 3×; PNG only.
  - **Clean**: on by default, hides the zoom slider and toolbar in the image.
  - **Save image**, with a status line ("Preparing image…", "Image saved.").
  - Beside it, **Download data (CSV)** for exactly what is drawn (GRA-003).
- **Rules**:
  - GRC-26a The image SHALL be drawn from a hidden copy of the chart at the chosen size, so the chart on the page does
    not change.
  - GRC-26b The image SHALL have a white background, the title, a subtitle built from the chart's state (unit,
    versions, drill path, filters, index year, today's dollars), the current zoom range, and a source line at the
    bottom ("Source: aeroprice, <file name>, engine <version>, <date>").
  - GRC-26c Fonts and margins SHALL scale with the preset size so text stays readable at 800 × 600 and does not look
    small at 1600 × 900; a long subtitle SHALL wrap rather than run off the edge.
  - GRC-26d The file name SHALL be the chart title, the shown series and the date, in lower case with hyphens
    (`capex-by-project-base-board-2026-12-10.png`).
- **Needs**: Now. ECharts `getDataURL` / `renderToSVGString` on a hidden instance gives PNG and SVG. Extends #7.
- **Source**: csv.co.nz/nz "Download image" (`export_options.js`).

---

## Notes for builders

- Build C00 first; most entries rely on it.
- C08 (difference from baseline) and the baseline-dashed overlay are best as `ChartSpec` options, not separate charts.
  That is a contract change (`src/contracts/chart.ts`): add it with its spec line and test.
- C05, C06 and C22 all need the engine to run a mixed state. Do that once in engine core.
- Ratios (C02, C10, C11) and splits (C03) are model values: put them in calc nodes so the graphing module stays at
  sums and filters.
- The older explorer linked each chart to the calculation blocks it explains ("Show graph" from a formula-map block).
  Worth keeping in mind for step 7 (chart builder): store a `explains` list of node ids on each preset chart.
