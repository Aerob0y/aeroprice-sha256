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
every model year of a version that has revalued lines; a missing year stops the run with an error instead of
quietly giving no revaluation.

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
