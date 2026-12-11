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

## Asset roll-forward

Each asset line rolls forward one year at a time: opening + additions + revaluation - depreciation - disposals =
closing, and next year's opening is this year's closing. Nothing is computed in closed form from the base year, so
revaluation and depreciation cannot drift apart (CALC-AST-006 checks this on every Southlake version).

**First-year depreciation.** The `firstYearDepreciation` setting picks when capex starts depreciating:

| Value | Commissioning year | Later years | Last year |
| --- | --- | --- | --- |
| `next-year` (default) | none | value / remaining life | the rest |
| `half-year` | value x 0.5 / life | value / remaining life (life - 0.5, then one less a year) | the last half year |
| `full-year` | value / life | value / remaining life | the rest |

Value is opening + revaluation, plus the additions in the commissioning year when that year is depreciated. Under
`half-year` an asset with a 4-year life is depreciated over five financial years (half, four full, ... , half), and
the year whose remaining life is at most the years depreciated takes the whole value, so every convention ends at
exactly zero. The setting is global, not per version: it is an accounting convention, not a pricing option.
Existing assets are already part way through their lives and are not affected.

Choice made: aeroprice has only straight-line and no-depreciation methods. For diminishing value the reference
convention is rate / 2 in the commissioning year and then the full rate; that applies when a diminishing-value
method is added.

**Revaluation by pool.** A class marked Revalued is indexed by CPI on the opening value. Parameter rows switch this
off (or back on) by pool, version and year, in the same way as price tilts:

- `Revalue: <pool>`, for example `Revalue: Commercial` = 0, stops revaluation for lines that start in that pool;
- `Revalue` = 0 stops it for every pool that has no row of its own;
- no row means 1 (revalue); a dated row applies to that year only and wins over an undated one.

So a child version can run development-charge assets on an unindexed RAB by holding one row. CPI must be given for
every model year of a version that has revalued lines, up to its last dated CPI (later years hold that rate, see
below); a year missing between dated rows stops the run with an error instead of quietly giving no revaluation.

Choice made: the switch is by **pool**, the Pool attribute each asset and capex line starts in, not by end point.
The roll-forward runs per line before allocation, and an end point usually receives parts of several pools, so a
per-end-point switch would need revaluation to move after allocation. Pools are where development-charge assets
would be kept apart, so a pool switch covers the example in the issue.

**Asset charge profiles.** How a line's value is recovered over its remaining life, chosen per version with
undated parameter rows (a child version inherits them and can override any one):

| Parameter | Value | Meaning |
| --- | --- | --- |
| `Asset profile: Straight` / `Tilted` / `Level` / `Indexed` | 1 picks it, 0 does not | none at 1 = Straight |
| `Asset profile growth` | rate, default 0 | Tilted: depreciation growth g; Indexed: charge growth |
| `Asset profile index: CPI` | 1 or 0 (default) | Indexed: grow the charge by each year's CPI instead of the growth |
| `Asset profile existing assets` | 1 or 0 (default) | also profile existing assets over their remaining life |
| `Asset profile recut` | 1 (default) or 0 | re-cut the annuity every year from the value left at that year's WACC, or fix it in its first year |
| `Asset profile from` | a year such as 2030 | first financial year profiled; straight line before |

- **Tilted**: depreciation = value x years / S, S = ((1 + g)^m - 1) / g, m the remaining life (straight line at
  g = 0). Depreciation then grows by g a year and the total is the value.
- **Level and Indexed**: an annuity. F = sum of p_k G_k (1 + r)^-T_k over the remaining life split into this year's
  part (p_0: 1, or 0.5 in a half-year commissioning year), whole years and any final part year, with mid-points T_k
  and index G_k. Charge C = V / F, closing = V (1 + r)^p_0 - C p_0 (1 + r)^(p_0 / 2), depreciation balances. V is
  the opening value plus any additions depreciated this year; revaluation is not added to V but taken out through
  depreciation, so the building block (depreciation - revaluation + WACC x opening) stays the annuity charge. With an
  index, depreciation can be negative early on. CPI beyond the model horizon holds the last model year's rate.
- With recut 0, the charge set in the line's first profiled year is kept (indexed), the value rolls at each year's
  WACC, and the last year of life writes off what is left.
- **Carried forward** (an `asset_roll` column) = closing under the profile - closing the line would have under
  straight line with the same convention and revaluation. It is 0 under Straight.

Choices made:

- Profile options are undated (a dated row is an error): a profile changing part way through an asset's life is
  better expressed with `Asset profile from`.
- "CPI x the asset's own volume growth" is not built. It needs a decision on which units pay for a pool's assets
  (the charges recovering its end points have different bases, and a year with no volume, such as turboprop in
  FY2031, makes growth undefined). Asking for it stops the run with "not built yet".
- aeroprice has one asset book, so the profile changes the pricing RAB, and also tax depreciation (which equals
  regulatory depreciation in aeroprice today).
## Development charges (levies)

A development levy recovers one project through its own charge. In aeroprice it is an ordinary charge with an end
point of its own and four optional columns in `charges.csv`:

| Column | Meaning | Blank means |
| --- | --- | --- |
| `Periods` | Its own pricing periods, written like `pricingPeriods` (e.g. `BDL1: FY2027-FY2032`). They can start before the global periods (in a past year of the model) and be long. | The global `pricingPeriods` |
| `First charge year` | First year the levy is charged (`FY2029`). Before it the price index is 0; in it, 1. | The first year of each period |
| `Profile` | `Fare index` (CPI and tilt, reset to 1 at each period start) or `Asset growth` | `Fare index` |
| `Hold on zero` | `Y`: under Asset growth, hold the ratio at 1 when last year's gross value is zero | An error in that case |

**Asset growth.** After the first charge year, index = last year's x (opening gross asset value this year / last
year's) x (1 + CPI) x (1 + tilt), and it never resets at a new period, so the levy steps up in the year after capex
in its pool is commissioned and carries that level into later periods. Each period's level is still solved so that
PV revenue = PV requirement over that period, discounted from the period's own start with the WACC of its first year.

**Gross asset value** is new in the asset roll (`Opening gross`): the cost in service at the start of the year (an
existing asset's Cost, or its opening book value if Cost is blank; capex from the year after commissioning), plus
revaluations to date, until disposal. A fully depreciated asset still counts.

Tilts are per charge already (`Tilt: <charge>` parameters, by version), so a levy's tilt needs nothing new.

Southlake: the **Baggage development levy** recovers a baggage system replacement (stage A commissioned in FY2028,
stage B in FY2030) in its own pool, `Baggage levy`, which has no allocator rows and so is its own end point. It is
charged on every passenger over `BDL1: FY2027-FY2032` from FY2029, on Asset growth, holding on zero.

Choices made (for Michael to confirm):

- The profile uses the **opening** gross value, so it steps in the year after commissioning (when the asset is first
  in service for a full year), not in the commissioning year.
- A zero gross value without `Hold on zero` is an error, not an index of 0, so a levy cannot silently stop.
- Inflation in the profile is CPI with `priceEscalation` "CPI" and none with "Flat", as for the fare index; a tilt
  applies on top.
- Periods may start before the global ones but must sit inside the model years: years before the first model year
  have no data. Locking past years at their charged price (the implicit wash-up) is a separate issue; here past years
  in the period are priced like any other.

## Weighted charges, published charges and the unpriced sink

**Fixed weights.** Give charges that recover the same end point a `Weight` in `charges.csv` and they are priced
together on one weighted unit: weighted volume = sum of volume x weight over the group, one price per weighted unit
is solved so that PV revenue = PV of the end point's requirement (times the group's share), and each charge's price
is that unit price x its weight. So with a jet passenger weighted 1.5 and a turboprop passenger 1, the jet price is
exactly 1.5 times the turboprop price in every year. Charges without a Weight are priced on their own as before.

**Published charges.** The optional `published_charges` dataset (`Published charge`, `Charge`: one row per
component) builds the charge an airline sees from priced charges of the same basis, e.g. a domestic jet passenger
pays the domestic jet passenger charge plus the baggage development levy. The `published_charges` result sums the
component prices by version and year. Southlake publishes three passenger charges, each with the baggage levy.

**Unpriced sink.** An end point that no charge recovers, such as Southlake's `Commercial` (the non-aeronautical
till), stays in the building blocks so every dollar lands somewhere and totals reconcile, but it is never priced on
dummy units and never appears in prices or published charges.

Choices made (for Michael to confirm):

- All weighted charges recovering one end point form one group; there is no separate group name. Their shares add
  up to the group's share (blank on all of them means 1 when the group alone recovers the end point).
- Members must share Basis, Periods, First charge year, Profile, Hold on zero and tilt (otherwise the ratio would
  drift), and this is checked rather than assumed.
- Each member's `Revenue requirement` row is its part of the group's requirement by weighted volume that year (split
  evenly in a year with no volume), so a member's PV revenue need not equal its own requirement row; the group's does.
- A published charge is shown for every year any component is priced; a component outside its own periods adds 0
  (Southlake FY2027 shows the levy alone, at 0). Components must share a basis: per-passenger and per-tonne prices
  are not added.
- `prices` keeps its columns (no Weight column), so Southlake results and hashes do not move; Southlake's charges keep
  a blank Weight.

## Opex after the input years, CPI and horizon warnings

**Opex forecast.** `opex_forecast` sits between `input:opex` and `allocated:opex`. For each priced version (one with a
WACC) it fills the blank years of each opex line, from a start year to the model end, by its pool's method:

| Method | Blank year = | |
| --- | --- | --- |
| `pax_cpi` | last year x (1 + passenger growth) x (1 + CPI) | default |
| `cpi` | last year x (1 + CPI) | |
| `flat` | last year | |
| `manual` | nothing (zero until rows are supplied) | |

The optional `opex_forecast` dataset (Pool, From, Method) sets each pool's method and start year; a blank From, or a
pool not listed, starts the year after the version's last year with any opex, so lines that ended earlier stay ended.
Passenger growth is the version's total passengers this year over last year. Southlake lists its five pools
(airfield and terminal services on pax x CPI, floorplate and corporate on CPI, commercial flat); its opex already
runs to the model end, so nothing is added and results do not move.

**CPI after the CPI rows end** holds the latest dated rate (an undated CPI, if given, still wins), for revaluation,
price escalation and the opex forecast alike. Before, a missing CPI was an error. Only years after the last dated
CPI are held: a year missing between two dated rows is still an error (CALC-AST-008).

**Horizon warnings.** `horizon_checks` gives warnings, not errors, shown in the run report: a pricing period
(global or a charge's own) that runs past `lastFY` is truncated at `lastFY` and named; and a priced version whose
asset roll-forward or opex stops before the last priced year is named. The engine copies any result column called
`Warning` into the run report (ENG-018), so other checks can be added the same way.

Choices made (for Michael to confirm):

- The forecast runs only for priced versions (with a WACC): Actuals stops at its last actual year.
- A truncated period used to be an error; it is now priced on its first years with a warning, as the issue asks. A
  period that starts outside the model years is still an error.
- `manual` adds no rows (zero), so a pool left on manual shows up as an opex horizon warning if nothing is supplied.
- `pax_cpi` needs passengers in both years and stops with an error otherwise (for example past the end of the
  traffic forecast), rather than assuming zero growth.
- "Stops" means no row at all at or after the last priced year; a row of zero still counts as present.

## Other revenue

Some regulated revenue is not from a priced charge: airline leases and agency rental in the terminal, GA parking and
hangar fees, and so on. The optional `other_revenue` dataset holds those lines (Version, Date, Group, Line, Pool,
Amount in $000). Like opex, each line starts in a Pool and is spread along the allocation routes as
`allocated:other_revenue`, so it lands on the same end points as the costs it helps pay for.

Building blocks net it off **before tax**: requirement = opex + depreciation - revaluation + return + tax - other
revenue. Tax is unchanged, because the till still earns the full requirement (charges plus other revenue) and so has
the same taxable income; other revenue is in the tax base. Equivalently the after-tax requirement falls by other
revenue x (1 - tax rate). The building blocks show it as a negative "Other revenue" part, beside revaluation. `prices`
shows each charge's share (by the charge's Share of its end point) as "Other revenue", so Revenue + Other revenue is
the confirmation revenue. In "days" timing it arrives on the revenue dates.

Choices made (for Michael to confirm):

- Other revenue is a separate dataset rather than rows in `opex` with a negative sign, so its lines stay visible and
  it can be told apart from cost recharges (Southlake's utilities recharge stays a negative opex line).
- Each line must not also be priced as a charge (the pricing-mechanics pitfall): Southlake's GA line is parking and
  hangar fees, not landings, which stay priced charges.
- Other revenue larger than an end point's costs gives a negative requirement and price; this is not stopped.

## Cash-flow timing by days (disclosure template)

`cashFlowTiming` "days" prices on the Commerce Commission information-disclosure pricing template's timing, so the
IRR the template reports equals the WACC. Revenue arrives `revenueDaysBeforeYearEnd` days before each year end
(template default 148) and expenditure `expenditureDaysBeforeYearEnd` days before (default 182); the opening value
sits on the period's first day and the closing value on its last day. Time is days elapsed / 365 from the period's
first day, as Excel XIRR counts it, so a year holding 29 February is 366/365 long. Dates are ISO text turned into day
numbers by whole-number arithmetic; no Date objects.

In this mode the requirement is valued in **cash-flow form**, not as a sum of building blocks: for each charge, its
share of the end point's opening value (day 0), each later year's opening less the previous closing (an allocation
transfer, zero when shares do not change), additions (closing - opening - revaluation + depreciation, so net of
disposals), opex and tax on the expenditure dates, less the closing value on the last day. The first price is the PV
of those flows over the PV of volume x price index on the revenue dates. Tax is the building-block tax (CALC-BB-001),
paid on the expenditure dates; it is not recomputed on the priced revenue.

Choices made (for Michael to confirm):

- **The building-block form is kept for "mid-year" and "end-year"**, so Southlake results do not move. In that form
  every flow (revenue and requirement) is discounted by the same years, so mid-year and end-year give **identical
  prices**: the setting only shifts both sides by half a year. The building-block requirement is exactly the
  cash-flow form with everything at year end (capex too). So "days" with 182/182 is not within rounding of today's
  mid-year price; it is within rounding (0.05%) of the cash-flow form at exact half-year times, which is what the
  test checks. On Southlake (Base, FY2028) 182/182 moves terminal charges up about 2.4% (mid-year capex for the
  terminal expansion earns nothing until the year end) and airfield charges down about 0.6%; 148/182 adds a further
  0.7% to every charge. Moving mid-year itself to the cash-flow form would change Southlake results, so it is left as a
  decision.
- The WACC of the period's first year discounts the whole period, as in the other modes.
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
- **Chart C23** (GRA-019): stacked bars of the closing balance by FY and end point, for the first version on a path.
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
