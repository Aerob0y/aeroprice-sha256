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
price escalation and the opex forecast alike. Before, a missing CPI was an error.

**Horizon warnings.** `horizon_checks` gives warnings, not errors, shown in the run report: a pricing period
(global or a charge's own) that runs past `lastFY` is truncated at `lastFY` and named; and a priced version whose
asset roll-forward or opex stops before the last priced year is named. The engine copies any result column called
`Warning` into the run report (ENG-015), so other checks can be added the same way.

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
