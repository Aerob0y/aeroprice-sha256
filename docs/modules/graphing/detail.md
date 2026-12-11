# Graphing: detail

Choices made where an issue left room for more than one reading. Each is listed for Michael in the pull request.

## House rules (#40, catalogue C00)

- **Fixed colours** are for the capex `Group` values named in C00 (Terminal, Commercial, Landside, Corporate, Airfield,
  Utilities), taken from the eight-colour palette. Any other series takes the colours left over, in the natural order
  of every value the series column holds before the user's filters (but after a drill-down), so removing a series never
  recolours the rest. When there are more values than colours left, colours go in the order shown instead (and may
  repeat); "Other" is grey (#9c9a92).
- **Baseline** is a new optional `baseline` field in the chart spec, picked from a "Baseline" list next to the chart
  type. Its rows are kept even when the version filter leaves that version out; every other filter still applies. On
  bar charts the baseline is drawn as a dashed line over the bars (bars cannot be dashed), stacked on its own when the
  chart stacks.
- **Negative bars** already kept their fill in ECharts; the rule is now written down and tested. There is no xlsx export
  yet, so "invert if negative off" in xlsx (GRC-00a) waits for that export.

## Units (#11, catalogue C00)

- **No node changes.** A unit that points at a column ("by basis", "see Unit", "$ per unit of basis") is read per
  row by graphing (`src/graphing/units.ts`), so the calculation nodes and golden results stay as they are.
- **Bases in words:** Passengers, Movements and MCTOW show as "passengers", "movements" and "MCTOW tonnes" ("$ per
  passenger" and so on for prices).
- **Mixed units** (e.g. all three bases): stacked bars and stacked area refuse with a reason; side-by-side bars and
  lines are allowed only when the series or the x axis is the column holding the unit (split by Basis), and the
  subtitle then lists the units. "rate" and "share" are both shown as %, so parameters can share one axis.
- **Scale** is picked from the largest value the axis must reach (the tallest stack when stacked), which stands in for
  the largest tick. NZD is shown as "$" ($m, $k, $); other currencies keep their code.
- **Numbers table and CSV** keep the exact stored values, so they name the stored unit in words ("NZD thousands"; a
  rate as a fraction): a caption over the table, and the first CSV header cell ("FY (values in NZD thousands)").

## Totals (#8)

- **Stack labels are in the axis unit** ($m or $k, as the axis), so a label reads with the axis; the numbers table keeps
  the exact stored values (NZD thousands). The label is the exact Decimal total, scaled for display only.
- **Versions are never added:** with several versions shown, each version's stack has its own label and the numbers
  table has one Total row per version. A baseline line gets no label.
- **CSV** ends with one Total row (each series across the categories), as the issue asks; the totals across series
  per category stay in the numbers table only, so the CSV columns remain one per series.
- Totals are shown for stacked bars only, not stacked area or lines.

## Cumulative (#5)

- `cumulative` is optional in the chart spec and left out when off, so charts saved before it open unchanged.
- A running total carries forward over an empty year (FY2029 empty after FY2028 shows the FY2028 running total);
  years before a series' first value stay empty.
- With cumulative on, the Total column and the CSV Total row show each series' last running total (its total over the
  whole range), not the sum of the running totals. Bar labels still show each stack's height.

## Dates by financial year (#6)

- **Every date column** (type `date`: Commissioning date, Disposal date) is grouped by financial year wherever a chart
  uses it (across, split by, filter chips), with the year-end month from Settings. The filter row says
  "Commissioning date (FY)". An empty date stays "(blank)".
- **Exact dates are not kept** in tooltips or the numbers table: a bar is a whole financial year, so one date per bar
  would be misleading. The data tab still shows each row's exact date.
- **The year-end month reaches graphing as an option** to `aggregate` (from the app's settings), not through the chart
  spec, so a saved chart follows the model's setting. Graphing has its own small FY helper rather than importing the
  calculation module's (modules talk only through contracts).

## Download image and chart context (#7, catalogue C26)

- **Buttons:** "Download image" opens the C26 form under the chart (format, size, sharpness, Clean, Save image, status
  line); the CSV button is now "Download data (CSV)", as C26 names it. The issue's "Export PNG" label is covered by
  this form (PNG is the default format). The unlabelled save icon is gone from the chart toolbar, so every image
  carries its context; zoom and reset stay.
- **Subtitle:** unit · versions · drill path "by" the split (or "by <split>") · filters · cumulative · version and
  baseline notes. Version is not repeated as a filter; a filter that keeps every value is left out; more than three
  values read "4 of 9 chosen". The chart title itself stays the tab's name.
- **File names:** title, context and date, lower case with hyphens, cut at 150 characters
  (`capex-base-aero-development-plan-by-group-pool-airfield-2026-12-10.png`). The CSV uses the same name.
- **Source line:** "Source: aeroprice, <model name>, engine <version>, <date>"; the model name stands in for the file
  name, as the app does not keep the name of the file it was opened from.
- **Zoom:** the image keeps the zoom shown on the page and names its range ("FY2028 to FY2031") in the subtitle.
- **Font scale** is min(width / 1000, height / 600), kept between 0.9 and 3; the subtitle wraps at its " · " breaks.
- Index year and today's dollars (C25, #41) are not in the subtitle yet: they do not exist.

## Rates and shares (#9, catalogue C20)

- **Which measures:** a measure whose every row is a rate or share (unit `rate`, `share`, or read per row from a
  `Unit` column). Defaults are lines; allocators default to one source pool (`From`, the first) by destination (`To`),
  one side-by-side bar per year or "All years", so no bar adds two rows. Stacking is still allowed when the user picks
  it (e.g. one pool's shares stacked to 100%).
- **No totals for rates:** the numbers table loses its Total column and rows, and the CSV its Total row (GRA-012 is
  amended). Stacked-bar labels stay when the user stacks on purpose.
- **% everywhere on screen:** axis, tooltip, totals labels and the numbers table show 28.0% (at least one decimal, more
  when needed: 7.42%). The CSV keeps the stored fraction and says so in its header, as GRA-011 requires.
- **"All years"** is moved off the axis only when the x axis also holds dated years; it is then shown on a line under
  the chart, as the first column of the numbers table and the first CSV row. When it is the only value it stays.
- **Parameters tab:** a table first (one row per parameter and set of versions with identical values: "All versions",
  or e.g. "Base, High pax, Tilt -2%" and "Board, Washup" for WACC), then one small line chart per parameter that has
  dated values (Southlake: CPI), one line per version with its own values (versions that match are drawn once and the
  subtitle says "Same in every version"). The free explorer stays below.
- **Not done (for Michael):** C20's "line per version for WACC across years" needs each FY's resolved value ("All
  years" applied to every year). That is model logic (CALC-PAR-001) and graphing must not compute it; a resolved
  parameters result node in calculation would let the small charts draw WACC and Tax rate across years too.

## Key charts (catalogue views)

The **Key charts** tab draws the named charts of the [catalogue](catalogue.md) as ready-made views on the engine's
results. One version picker and one baseline picker at the top apply to every view; each view keeps Export CSV and
Show numbers.

How they are built:

- `src/graphing/views.ts` holds the pure part: the chart spec of each view and any regrouping of rows, always with
  the same exact sums and filters as `aggregate`. Ratios, indexes and splits are model values and come from
  calculation nodes, never from here.
- `src/app/components/Views.tsx` holds the views themselves. Marks that ECharts draws on top of the shared chart
  style (period lines, a line over a stack, a right axis, hatching) are added through the chart's `decorate` hook, so
  the shared chart code (`Chart.tsx`, `Explorer.tsx`, `aggregate.ts`) stays as it is apart from that hook and a
  `fold` switch.
- Requirement ids of the views are grouped by chart family (`GRA-PRICE-`, ...) rather than continuing `GRA-006`, so
  lanes adding other chart rules in parallel do not take the same numbers.

### Prices (C01, C02; #42)

- **Price per unit** shows one basis at a time (picker: Passengers, MCTOW, Movements), so a passenger price and a
  per-tonne landing price never share an axis. The y axis does not start at zero.
- Period boundaries are a dotted, labelled vertical line at the first year of each period, taken from the `Period`
  column of the result shown (`prices` or `average_price`), not from the `periods` node, so the view needs no extra
  result.
- **Average price per passenger** comes from the calculation node `average_price` (CALC-AVG-001): the catalogue
  left open whether this ratio is computed in graphing; it is kept out of graphing, as the module rule says. It is in
  dollars per passenger (revenue is in $000, so 1000 x revenue / passengers).
- `aggregate` sums with decimal.js at its default 20 significant digits, so a single value shown can differ from the
  result table after the 20th digit. Not changed here (shared code); noted for a later fix.

### Price bridge and capex against passengers (C05, C06; #46)

- **Mixed runs come from the engine worker** (ENG-019): each view asks for its own mixes on its own channel, with
  only the `average_price` and `prices` results sent back. The views say "Running the model…" while they wait. The
  bridge is about six model runs and C06 four; each mix keeps its own engine in the worker, so changing the year or
  the charge needs no new runs.
- **Direction:** the bridge goes from the baseline (A, picked at the top) to the chosen version (B), so it reads
  "why is B's price different from the baseline's". Both views need a baseline.
- **Steps and datasets:** Allocation = `allocators`; Timing and parameters = `parameters` (pricing periods are a
  setting, the same in every version, so there is nothing to swap for them); Capex and assets = `capex` (assets have
  no versions); Traffic = `traffic`; Opex and other revenue = `opex` and `other_revenue` (other revenue is netted off
  the requirement, so it goes with opex rather than as a sixth cause). Any other dataset with versions goes in a last
  "Other inputs" step, so the bridge always ends at B. A step with nothing to swap is still shown, at zero.
- **Exact sums:** a step is the run's value less the previous run's, worked out at 80 significant digits (not the
  20 that `aggregate` uses), so A plus the steps is B's value to the last digit. The first run is A's model and the
  last is B's (ENG-016), so the end bars are the normal prices.
- **What is measured:** the average price per passenger (C02 node) or one charge's price, for one year (picker,
  first year by default). The catalogue's "one waterfall per charge" is the charge picker.
- **Drawing:** totals dark, rises orange, falls blue (as in C14), the value axis fitted to the data (not from zero),
  so small steps are visible; labels "+$0.40" / "-$0.15".
- **Capex against passengers** runs on the chosen version with only capex and/or traffic swapped for the baseline's,
  so every other input (opex, parameters, allocation) is the chosen version's. Lines: this capex blue, baseline capex
  grey; baseline traffic dashed. The effects table shows the first year of each pricing period (all years if the
  periods are not known); Show numbers and the CSV hold the four lines for every year.

### Required revenue (C04; #44)

- The view combines one sum per block (`buildingBlocksData`) rather than a new node: each block is a fact column of
  `building_blocks`, so the chart is still sums and filters. Revaluation is already negative in the result, so it
  stacks below zero; the requirement is a dark line on top, and the baseline's requirement a dashed line.
- Default scope is all priced end points; the picker lists every end point in the result, including ones no charge
  recovers (Southlake: Commercial), so their requirement can be looked at too.
- "Adds up exactly" is checked to 1e-12 rather than digit for digit, because `aggregate` rounds each sum to 20
  significant digits (see above).
- Only the chosen version's blocks are stacked; the baseline is shown as its requirement line only, so two stacks
  never sit on top of each other.

### Opex (C09, C10, C11; #48)

- **Opex by division** has a Priced / All switch: priced reads `allocated:opex` filtered to priced end points, all
  reads `input:opex` (before allocation). Click a bar to drill Division > Department > Cost centre; the crumbs go back.
  Priced plus unpriced allocated opex equals all opex every year (checked in the tests on Southlake Base).
- The ratios are calculation nodes: `opex_share` (priced share by division) and `opex_per_passenger`, with the CPI
  index in its own node `cpi_index` so other charts (today's dollars, C25) can reuse it.
- "Passengers" for opex per passenger is all traffic passengers of the version (`input:traffic`), not only the
  passengers the passenger charges are levied on; the two are the same on Southlake.
- "First-year dollars" means the first model year (`firstFY`), where the index is 1. The catalogue says "the first
  year shown"; the view shows every model year, so the two agree until a year range option (C25) exists.
- Opex per passenger shows the chosen version only (no baseline), so the chart keeps three lines.

### Capex (C12, C13; #49)

- **What's being built** plots capex by the year it is spent (`input:capex` FY, from the Date column), not by the
  commissioning year the catalogue mentions: Southlake's Date is the spend date, and the asset base view (C15) will
  show commissioning. A commissioning-year switch can be added once `input:capex` carries a commissioning FY (a calc
  change; converting dates to years is the calculation module's job).
- The threshold is in $000 (default 5000 = $5m) and can be changed in the view. A project is also named when an
  optional `Call out` column (Y / yes / true / 1 / x) flags it on any of its rows. Southlake's `capex.csv` has no
  such column yet, so nothing is flagged there; the tests add one.
- A project is keyed by Group and Project, so the same project name in two groups is two segments.
- Segments are summed in `capexProjectsData` with exact decimals (regrouping sums, no model values).
- A label is drawn when its segment is at least 14 px tall on a plot of the view's height, against the tallest
  year's total (`labelFits`); names longer than the bar are cut with an ellipsis.
- The legend lists groups only (one entry per group, standing for its first segment); the subtitle says
  "hatched: smaller projects". Clicking a legend entry hides that one segment, not the whole group.
- **Largest projects** sums over every year in the result; the priced part is `allocated:capex` on priced end
  points. Southlake's Commercial projects (land purchase, hotel site) show no priced part, as expected.

### Capex moved between versions (C14; #50)

- **Two measures** under "Show": "Capex amount" (the plain difference: `input:capex` Amount of the chosen version less
  the baseline's, through the `compare` option of `aggregate`, GRA-CMP-001) and "Value at next reset (wash-up)" (the
  `washup` node, CALC-WASH-005: "One at a time" rows summed by project, the total bar the "Together" rows).
- **One bar per project and year is the default.** A project that only moves (Southlake: Washup against Board, stage 2
  a year later) nets to zero over all years and would have no bar; by year it shows the falls in FY2030 and FY2031
  and the rise in FY2032, with a total of zero, which is what the issue's check asks for. Untick "One bar per project
  and year" for the catalogue's one bar per project over all years. There is no year range picker: "the years shown"
  are all model years.
- **Threshold** ("Bar from", default 100 = $0.1m, in $000): a change whose size is at or below it has no bar but is in
  the total, and the note says how many. A change of exactly zero is never a bar.
- **Colours:** falls in the first series colour (blue), rises in the second (orange), the total dark; no red/green,
  because more capex is not good or bad in itself. The three are separate series with one value per bar, stacked on
  one stack, so the legend, numbers table and CSV read "Fall", "Rise", "Total". Each bar has a signed $m label; the
  project names sit at the bottom of the plot (axis not on zero), turned 30 degrees and cut at 200 px.
- **Wash-up pairs come from the node,** not the pickers: the node washes each priced version up against its
  comparison base (Washup against Board on Southlake), so the wash-up measure uses the chosen version only and names
  its base in the subtitle; the baseline picker does not apply. "Value at year" in the catalogue (GRC-14b: carried to
  a chosen year) is the node's fixed year, the start of the next period ("Due from"), not a free choice.
- **Together vs one at a time:** with the wash-up, the total bar is the "Together" amount, which need not equal the
  sum of the project bars (prices are smoothed over the period); the note says so. On Southlake only one project
  moves, so the two agree.

### Assets (C15, C16; #51)

- **Asset base roll-forward** reads `asset_roll` (all assets) or `allocated:asset_roll` filtered to priced end points
  (picker "Assets"). `assetRollData` sums each movement column; depreciation and disposals are turned below zero
  there (a sign flip for drawing, not a model value). Opening is kept in the data, numbers and CSV so the roll can be
  checked, but is not drawn (it is last year's closing).
- The closing line moves to a right axis when it is more than five times the tallest stack of movements
  (`needsOwnAxis`), as the catalogue says. On Southlake Base it stays on one axis (closing is under three times the
  largest year's movements).
- For the priced variant, a year's opening need not equal last year's priced closing: allocation shares can change
  between years (Southlake's Floorplate split moves in FY2030). Opening + movements = closing still holds within
  every year.
- **Asset base by class** stacks `Closing` by Class group with click-to-drill into Asset class (the `Asset classes`
  hierarchy of `asset_roll`). "New capex as its own class" relabels rows whose `Source` is "Capital plan" as
  "New capex" at both levels (`assetClassTable`), so drilling into it stays one series. Fixed class-group colours
  (GRC-00b) are left to the house-rules lane (#40); this view uses the shared palette.

### Allocation (C17, C18, C19; #52)

- One year picker is shared by "Where each pool sends its costs" and "How much each pool carries"; it lists the
  years of `allocation` and starts at the first one. The version is the Key charts version picker; these two views
  show one version only (a 100% bar per pool has no sensible baseline overlay).
- **Where each pool sends its costs** shows every node that passes cost on (every `Pool` of `allocation`), including
  intermediate nodes such as Southlake's Airfield till and Specified Terminal, because each is a split someone sets in
  `allocators`. A pool with no allocator rows (Southlake: Commercial) keeps its own cost and has no bar here.
  Priced end points take the series colours in order; the others are greys. The catalogue's "click a segment to see
  the route" is a hover tooltip: the routes (Pool > Step 1 > ...) with each route's share, shown when there is more
  than one route or the route passes through another node (`poolRoutes`).
- **Priced share by pool** sums `allocation` shares to priced end points (or to one end point picked in "Share to",
  the catalogue's variant), one line per pool, baseline dashed. A pool with no share to those end points has no line
  rather than a zero line (aggregate keeps only rows that pass the filter).
- **How much each pool carries** sums `allocated:opex` Amount and `allocated:asset_roll` Closing by Pool for the
  chosen year: the same as the unallocated sums by pool, as allocation passes every amount on. Horizontal side-by-side
  bars, pools sorted by opex plus asset value.

### Change from baseline (C08; #47)

- Built as the catalogue suggests: a `ChartSpec` option, `compare: { baseline, mode: "difference" }` (optional, so
  saved charts without it load unchanged). `aggregate` hands a spec with `compare` to `src/graphing/compare.ts`, which
  sums this version and the baseline separately with the same filters and drill, then subtracts with exact decimals.
  The difference of two chart sums is a display transform (like a filter or the index view of C25), so it stays in
  graphing; it is not a model value.
- "This version" is the first value of the chart's Version filter that is not the baseline, or Base when the chart
  has no Version filter. A chart split by Version, a table without a Version column, or a Version filter holding only
  the baseline gives a clear error instead of a chart.
- A value missing on one side counts as zero (a market only in one version shows its whole value); a cell missing on
  both sides stays empty, so a year neither version has is a gap, not a zero.
- In the explorer (every results tab and saved charts), "Show" offers Levels or "Change from <version>"; the subtitle
  says "change: <version> less <baseline>". The Key charts tab has a "Change from baseline" view on traffic (measure
  and split pickers, Market by default) that uses the version and baseline pickers at the top. Side-by-side bars draw
  negatives with the series' own fill and the category axis sits on zero; the bar style itself is left to the
  house-rules lane.
- The calc-side comparison of prices and the revenue requirement between two versions (#15) is a separate
  calculation node on PR 60; it is not on this branch, so this option is built only from the chart's own sums.

### Chart options panel (C25; #41)

- Every explorer chart (each results tab and each saved chart) has a "Chart options" panel above it, open by default
  on screens 900 px or wider and closed on narrower ones. Its summary line names the pick ("Chart options: Base,
  Board · FY2027-FY2031 · index FY2027 = 100"). The Key charts views keep their own pickers and have no panel.
- The options are one optional `ChartSpec` field, `options` (`ChartView` plus `beside` for Compare), so charts saved
  before it load unchanged and are drawn as before. Every option is left out when off. The transforms are in
  `src/graphing/options.ts` (`applyView`), applied after `aggregate` to the chart's own sums, in this order: series
  pick, today's dollars, index, years. The panel and the two drawing options (legend, axis range) are in
  `src/app/components/ChartOptions.tsx`; legend and axis go through the chart's `decorate` hook, so `Chart.tsx` is
  unchanged. The numbers table and Export CSV show what the chart shows (after the options).
- **Series picker**: a drop-down of tick boxes over the series values (each version of a ticked value is kept). With
  seven or fewer series all start ticked; with more, none is picked (the chart folds into "Other" as before) and the
  first tick starts a pick of one. A box that would leave none ticked, or tick an eighth, is disabled.
- **Versions**: the same drop-down, writing the chart's Version filter (the Version chips under the controls stay
  and show the same choice).
- **Years**: from and to drop-downs and two range sliders (first year, last year) in the panel. These are a separate
  control from the ECharts zoom slider under the x axis, which still zooms within the years shown; linking the
  ECharts slider to the saved years would need a change to the shared `Chart.tsx`, left for after the house-rules
  lane (PR 61) has landed its changes there. Years apply when the x axis is FY.
- **Index from**: divides each series by its own value in that year x 100, with Decimal at the 20 significant digits
  `aggregate` uses. A series with no value or zero there is left out with a note under the panel.
- **Today's dollars**: only for money measures (a unit with "$" or a currency code such as NZD000; "first-year" units
  are already real). The index is `cpi_index` (CALC-CPI) of the series' version (for a change-from-baseline chart,
  the version shown, not the baseline), rebased so the first year shown is 1, as the catalogue says. A year with no
  CPI index is left empty with a note. The unit reads "NZD000 in FY2028 dollars".
- **Axis range**: "Start at zero" (the default, the chart as before) or "Auto (fit the data)" (ECharts `scale`).
- **Right axis for a second unit**: not built. An explorer chart adds up one measure, which has one unit, so every
  series shares an axis. It is needed once a chart mixes units (per-row units arrive with the house-rules lane, PR 61).
- **Compare**: a tick box that opens a second copy beside the first (stacked on narrow screens), with its own panel,
  options and versions (`options.beside`); it starts as a copy of the first chart's options with years linked.
  Measure, split, filters, drill and chart type are shared. "Link years" copies a change of years to both.
- **Page address**: the hash holds the tab and the chart spec shown on it as JSON (`#tab=ds:input:capex&chart=...`),
  written with `history.replaceState` on every change, so a reload or a copied link opens the same chart. Only the
  results tabs carry a chart (the saved charts are in the model file). An address with a bad spec is ignored. The
  model itself is not in the address: a link opens on the model loaded at start (Southlake Regional).
