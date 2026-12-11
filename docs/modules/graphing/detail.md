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
