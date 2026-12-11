# Calculation: detail

## Rules for every node

- Read only what is declared in `reads`. The engine passes nothing else.
- No clock, random numbers, locale, network, environment, or `Math` functions whose last digit can differ between JavaScript engines. Use `Decimal` from `src/calc/decimal.ts`.
- Sort keys before producing rows, so output never depends on input row order.
- Bump `version` whenever the logic changes.

## Time grid

A financial year is named by the calendar year it ends in. With a June year end, 1 July 2027 to 30 June 2028 is
FY2028. Dates are handled as ISO text (`YYYY-MM-DD`), never as JavaScript Date objects, so time zones cannot shift
a date into the wrong year. Discount timing is mid-year: 0.5 years for the first year, 1.5 for the second, and so on.

## Versions and inheritance

The `versions` dataset lists each version and its parent, for example Actuals > Base > Board > Washup, with High pax
as a second child of Base. A child holds only the rows that differ from its parent. To resolve a version:

1. List the chain from the top ancestor down to the version.
2. In each version, add up rows that share a key. The key is the date plus the dimension columns, not `Version`,
   attributes or facts.
3. Walk down the chain; a key's row in a lower version replaces the one above.

So Base holds the forecast and inherits past years from Actuals, Board changes only terminal stage 2's cost, and
Washup moves stage 2 a year later by giving the old years a zero row and the new years new rows. Attributes such as
the commissioning date are not part of the key, so Washup can also change the commissioning date. An undated row,
such as WACC, is replaced only by another undated row.

Each dataset picks its own version through a setting (`trafficVersion`, `capexVersion`, and so on), so a
scenario can combine, say, High pax traffic with the Washup capital plan.

## Volumes

Traffic for the selected version (inheritance applied) is assigned to a financial year from each row's date, kept
only if the year is inside the model horizon, and summed by year, market and aircraft. Monthly and annual rows can
sit in the same file. Passengers, movements and MCTOW must be whole numbers of zero or more.

## Allocation

Allocators are rows of From, To and Share. A node that receives cost can pass it on, to any depth, so a cost can go
Corporate > Airfield > Airfield till > General aviation > Helicopters. A node with no outgoing rows is an end point.
For each version and financial year:

1. Take each node's rows for that year if it has dated ones, otherwise its undated rows.
2. Check that the shares out of every node add to exactly 1, none is negative, and no route loops.
3. From every node with outgoing rows, follow every route to its end point and multiply the shares along it.

The `allocation` result lists those routes (Step 1..Step N, a drill-down hierarchy called Route) with their shares.
Each cost dataset with a Pool attribute (opex, capex) is then spread along its pool's routes as `allocated:<dataset>`.
A pool with no allocator rows keeps its cost. The total out always equals the total in.

## Charge volumes

Each charge names a Basis (a traffic fact: Passengers, Movements or MCTOW), the end point it recovers, and optional
filters (Market, Aircraft, Weight band, Time band). Its volume is the basis summed over matching traffic. A blank
filter means all, so landing charges by weight band, a peak surcharge on peak movements, and per-movement GA and
helicopter charges are all just rows in `charges.csv`.

## Price tilt

A tilt changes the shape of a price path, not what it recovers: from the second year of a pricing period the price
index rises by (1 + CPI) x (1 + tilt), or by (1 + tilt) alone with `priceEscalation` "Flat". The first price is
then set as before, so the present value of revenue still equals the present value of the requirement for each
charge and period. A tilt of -0.02 makes prices fall 2% a year in real terms from a higher starting price.

The tilt is a **parameter**, not a setting or a `charges.csv` attribute, so it varies by version and pricing options
can be compared side by side: a child version holds only its tilt rows and inherits everything else. Rows in
`parameters.csv`:

- `Tilt: <charge>`, for example `Tilt: Domestic jet passenger`, tilts one charge;
- `Tilt` tilts every charge that has no row of its own;
- no row means a tilt of 0, which gives exactly the untilted prices.

A dated row applies to that financial year's step (the first year of a period has no step, so its tilt is unused);
an undated row applies to every year. The `prices` result shows the tilt of each year in its `Tilt` column. Southlake
has a `Tilt -2%` version, a child of Base with one row, `Tilt` = -0.02, priced next to Base.

## Locked years and past revenue (implicit wash-up)

A pricing period that started in the past can be re-solved part-way through. An optional `past_prices` dataset
(columns Version, Date, Charge, Price, Revenue; Price in $ per unit of basis, Revenue in $000) locks a charge's year:

- its revenue is the **Revenue** given (actual revenue, for history), otherwise **Price x the current volume
  forecast** (a set price for a future year);
- it carries no weight in the solve, and its known revenue is netted off the requirement:
  first price = 1000 x (PV(requirement) - PV(known revenue)) / PV(volume x price index of the unlocked years);
- discounting still runs from the period start, so the remaining years recover whatever makes the whole period's PV
  zero: past over- or under-recovery is washed up at the WACC.

The `prices` result marks these years `Locked` = "Yes". Rows follow version inheritance like any input, so a child
version inherits its parent's locked years.

Choices made (for Michael to confirm):

- **Both given:** Revenue wins for the money and Price is the price shown. **Revenue only:** the price shown is
  revenue / volume (0 when there is no volume).
- **The price index keeps running** through locked years, so the unlocked years' prices keep the path's shape
  (CPI and tilt) from where an unlocked path would have been; locking years at their solved prices changes nothing.
- **Every year locked:** nothing is solved and the set prices stand; confirmation then shows the gap.
- A row with neither price nor revenue locks nothing, so a child version can unlock a parent's year with a blank row.
  Rows for years outside every pricing period are ignored. An undated row or an unknown charge is an error.
- Southlake's sample files have no `past_prices` file yet (the tests add one); a sample "set prices" version could
  be added with the next data refresh.
- Taxes: the building-block tax does not depend on revenue, so known revenue is before tax and netted off as is.

## Confirmation: IRR equals the WACC

`confirmation` proves each priced version: over each pricing period and for each end point a charge recovers, an
investor who pays the opening asset value, receives each year's revenue less opex, tax and capex, and is left with the
closing asset value, earns exactly the WACC. With transfers (below), the check is

```
PV(revenue - opex - tax - additions + disposals) + PV(closing value, last year) - PV(transfers) = opening value
```

Choices made (for Michael to confirm):

- **Timing.** The check takes each year's cash flow and closing value at the end of its year in the period, and the
  opening value at the start of the period, discounting at the WACC of the period's first year as `prices` does. That
  is the timing the building blocks assume: they give a full year's return (WACC x opening value) whatever
  `cashFlowTiming` says. A second column, "Difference at cash-flow timing", repeats the check with each year's cash at
  its `periods` discount years (mid-year for Southlake), the earlier engine's convention (opening at the period start,
  closing at year end, flows mid-year). On Southlake mid-year that difference is not zero (a few hundred $000 per end
  point): the building blocks would need a timing adjustment for the IRR to equal the WACC on mid-year cash. Note
  also that with one WACC per period, `cashFlowTiming` does not change prices at all today, because the same shift
  applies to revenue and requirement.
- **Transfers.** When allocation shares change between years (Southlake's Floorplate split changes in FY2030), an
  end point's opening value differs from its closing value the year before. The difference is treated as capital
  moved in at the start of the year; it nets to zero across end points.
- **Disposals** leave at book value and count as cash received at the end of the year.
- **Simplifications the check relies on:** capex earns no return before it is commissioned (additions are the cash
  outflow, in the commissioning year; no WIP return); tax is the building-block tax (tax depreciation equals book
  depreciation, no losses carried forward); one WACC per period (a WACC that changes within a period makes the check
  fail, as it should).
- A row passes when the difference is within 1e-20 $000; actual Southlake differences are around 1e-29.

## Version comparison

`comparison` lines up each priced version against a base version, by financial year, in long format (one row per
version, year, measure and item), ready for the scenario comparison view: Price and Revenue per charge, and Opex,
Depreciation, Revaluation, Return on capital, Tax and Revenue requirement per end point. Each row has the value, the
base value, the difference and the % difference. On Southlake: Board vs Base, High pax vs Base, Tilt -2% vs Base and
Washup vs Board.

Choices made (for Michael to confirm):

- **Base.** The base is the version's parent in `versions.csv`. When the parent is not priced (no WACC), the nearest
  priced ancestor is used; Base itself, whose parent Actuals is not priced, is not compared. There is no setting to
  pick another base yet: adding one means a new setting in every save file; the node exports `compareVersions` so a
  view can compare any two versions.
- **Missing rows** count as 0 (for example a charge with no price in a year), so differences still add up.
- **% difference** is a ratio (0.05 = 5%) and blank when the base value is 0. Revaluation keeps the sign it has in
  `building_blocks` (negative: it lowers the requirement), so block differences add to the requirement's difference.
- One table holds measures in different units, so it has a `Unit` column ("$ per unit of basis" for Price, "$000"
  otherwise); a chart should filter to one Measure.

## What's in the price

`price_build_up` splits each charge's price, each year, into the building blocks of the end point it recovers:
part = price x block / revenue requirement, for Opex, Depreciation, Return on capital, Tax and Revaluation
(negative). The explorer's "What's in the price" tab opens as a stacked bar chart of one charge by FY (chart C03).

Choices made (for Michael to confirm):

- **Smoothed prices.** Within a pricing period the price is smoothed, so a year's split uses that year's requirement
  mix: it says what share of this year's price each block makes up, not what that year's costs alone would charge.
- **Exact sum.** Each part is rounded to the price's decimal places (about 33) and the few units left over in the last
  place go on the largest part, so the parts add to the price exactly. Chart sums keep 20 significant digits.
- **No requirement in a year** (possible when the period's other years carry the cost): every block is 0 and the whole
  price is a "Not split" part.
- **Chart.** The preset opens on Base and the first passenger charge. ChartSpec has one chart type, so the catalogue's
  price line over the stack is not drawn; the stack's total is the price, and `Price` is on every row of the table.
  Series follow the explorer's natural (alphabetical) order, not the catalogue's fixed block order. On Southlake only
  the landing charges show revaluation (revalued land is in the airfield).

## Price path with a carried balance

`price_path` lets a version charge an agreed path (for example a flat real price) instead of the stepped model price
without losing value: each year's difference in revenue goes to a balance that earns the WACC until it is recovered.

```
Difference_t = model revenue_t - path revenue_t                       ($000, mid-year)
Closing_t    = opening_t x (1 + WACC_t) + Difference_t x (1 + WACC_t)^0.5
```

Positive means owed to the airport. The balance sits beside the asset base, before tax; for disclosure the
carry-forward adjustment is the balance after tax with its sign flipped, -closing x (1 - tax rate).

Each version's path is one row of an optional `price_paths` dataset: Version, Target, Growth (a fact, may be blank),
Start and End (`FY2030` or `2030`, blank = the version's first and last priced year). Like any input it follows
version inheritance. Targets: `model`, `price_nominal`, `price_real`, `revenue_nominal`, `revenue_real`, `custom`
(price growing by Growth a year) and `agreed` (prices typed per charge and year in an optional `agreed_prices`
dataset: Version, Date, Charge, Price). The start level is solved per charge so PV(path revenue) = PV(model revenue)
over the horizon, so the balance closes at zero at the horizon end, not at each period reset.

Choices made (for Michael to confirm):

- **Per charge.** Each charge is solved separately (the reference solves each till and unit); the chart stacks the
  balances by end point.
- **Model revenue** is the `prices` revenue, so locked years (#30) count at their known revenue.
- **Revenue targets with no volume.** A year with no volume earns no path revenue and the level is spread over the
  years with volume (as `prices` does), instead of the earlier engines' error; Southlake's turboprop FY2031 has none.
- **Agreed prices** are used only with target `agreed`; a version with typed prices and no target takes `agreed`.
  Untyped years charge the model price, nothing is solved, so the balance need not close at zero.
- **Discounting** is mid-year at each year's own WACC, from the horizon start, as the issue's formula sets; `prices`
  uses the period's first WACC. With one WACC (Southlake) the two agree, so over a horizon equal to the pricing
  period the confirmation (#14) still passes on path revenue.
- **Tax.** The building-block tax does not depend on revenue, so the confirmation on path revenue uses unchanged
  tax. The after-tax check (path revenue difference x (1 - tax) plus the after-tax balance) earns exactly the WACC at
  every year of the horizon when the tax rate is constant.
- Versions with no target get a `model` path (zero balance), so the node runs on every priced version. Southlake's
  sample files have no `price_paths` file yet (the tests add one), so the C23 preset opens on Base with zero bars.
- **Chart C23** (GRA-007): stacked bars of the closing balance by FY and end point, for the first version on a path.
  The catalogue's straight-line asset base line (for tilts) is not drawn: ChartSpec has one chart type.

## Residual RAB: levelising across periods

`residual_rab` solves one long price path over every pricing period (reference section 11) and rolls the asset base
forward with the revenue that path earns, so the deferral sits inside the asset base (RAB*) instead of in a balance
beside it (`price_path`). Per charge, with its share s of its end point:

```
Tax*_t     = s x building-block tax_t + tax rate x (revenue_t - s x requirement_t)
RAB*c_t    = RAB*o_t x (1 + WACC_t) - (revenue_t - s x (opex + additions - disposals) - Tax*_t)
RAB*o_t+1  = RAB*c_t + s x (straight-line opening_t+1 - straight-line closing_t)        (allocation transfers)
Implied dep = RAB*o + s x (additions + revaluation - disposals) - RAB*c
Deferral   = RAB*c - s x straight-line closing
```

The level is solved so RAB* closes at the straight-line value at the end of the horizon. The output shows the
levelised and model prices side by side, RAB* and straight-line RAB, implied and straight-line depreciation, the
deferral, and the requirement on RAB*, which equals the levelised revenue every year: that is what "the normal
periods priced on RAB* reproduce the long path" means.

Choices made (for Michael to confirm):

- **End-of-year flows, not (1 + r)^0.5.** The reference rolls RAB* with mid-year flows. Our building blocks give a
  full year's return on the opening value (the end-of-year convention the confirmation, #14, also found), so with a
  mid-year roll RAB* would not land on the straight-line value even with no levelising, and the requirement on RAB*
  would not equal revenue. The node therefore takes flows at the end of the year; with one WACC the levelised level
  is the same either way (a constant factor), only the roll changes. Moving to mid-year needs a timing adjustment in
  the building blocks first.
- **Tax responds to revenue.** Tax on the levelised revenue is the building-block tax plus tax rate x (revenue -
  requirement); this equals the building-block tax when revenue equals the requirement, and makes the deferral the
  after-tax shortfall, as the reference requires. Tax depreciation stays straight line.
- **Per charge.** Each charge carries its share of its end point's RAB, so a charge's RAB* is its own; sum over
  charges for the end point. The check that the short-period engine reproduces the path gives each charge its own
  end point (charges sharing an end point would otherwise share one requirement by Share, not by their own path).
- **Horizon** is every pricing period, which must run back to back; the path shape is the `prices` one (CPI or Flat,
  with each version's tilt), so g = 0 is `priceEscalation` "Flat" and g = CPI is "CPI". There is no separate horizon
  setting yet.
- **Locked years** keep their known revenue, as in `prices`; with every year locked nothing is solved.
- On Southlake (one period) the levelised prices are the model prices and RAB* meets the straight-line RAB at the
  end of FY2032; within the period RAB* differs by the usual within-period smoothing. The tests split the period in
  two to show levelising across a reset.

## Capex timing wash-up

`washup` answers "the prices were set on a capital plan; projects were then commissioned at other times: how much
should go back to (or come from) users at the next reset?" (reference section 7). For each priced version against its
comparison base (the version that was priced; Washup against Board on Southlake):

1. Each project's **main commissioning year** in each version is its amount-weighted average commissioning year,
   rounded half up. A project whose year differs has moved.
2. A move **qualifies** when it is at least `washupMinimumMove` years (either way), the project's base cost is at
   least `washupThreshold` $000, and none of its capex values (Plan, Group, Stream, class...) is listed in
   `washupExcludedGroups`. Southlake leaves out "Sustaining & Minor Works", with a $1m threshold and a 1-year move.
3. The base's chain is **re-run** with every line of each qualifying project moved by its move (dates shifted by
   whole years), keeping the base's cost, volumes, opex and parameters: timing only. Prices are re-solved for each
   period, so each year's revenue is what the airport would have been allowed.
4. Each year's **difference** (base revenue - washed-up revenue; positive = over-recovered, refund) is carried to
   the start of the year after its period ends: x (1 + r)^0.5 for the rest of its own year, then x (1 + r) for each
   later year of the period, at the base's WACC of each year. "Due from" names that year.

Rows come by version, period, attribution, project, year and charge. "Together" (Project "All moved projects") moves
every qualifying project at once; "One at a time" moves each alone, with its priced and outturn year and move. For
chart C14 (#50): filter Attribution "One at a time", x = Project, add up "Carried to next period"; the total bar is the
"Together" sum.

Choices made (for Michael to confirm):

- **Pairs** are the comparison pairs (#15): each priced version against its parent or nearest priced ancestor. The
  issue's "Base vs Washup" is available through the exported `washUp` function (the tests use it); on Southlake the
  node shows Washup against Board, its parent. Washed up against Base, Washup gives exactly what a Base child with
  only stage 2 moved gives (timing only, Base's cost).
- **Moves only.** A project in the base but not in the outturn version, or only in the outturn version, is not washed
  up (there is no timing to compare); cost changes are not washed up.
- **Together vs one at a time.** With interactions (prices are smoothed over the period) one-at-a-time amounts need not
  add to the together amount; the together amount is the wash-up, the others attribute it. No "interaction" bar is
  added.
- **Whole period.** Every year of every pricing period is washed up and carried to that period's end; a wash-up
  normally concerns only the period just ended, so read the period you need. The price is smoothed over the period,
  so a later move lowers revenue in every year of it, not only after the move.
- **Locked years** stay locked in the re-run, so a locked year's revenue does not change.
- **Not shown:** moved projects that do not qualify (their status is in `projectMoves`, not in the table).
- **Settings** are new: opening an older file adds them with the new-model defaults (threshold 1000, minimum move 1,
  no excluded groups), as STO-004 does.
