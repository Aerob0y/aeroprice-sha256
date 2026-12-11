# Calculation: overview

The calculation module is a set of nodes, each a pure function from declared inputs to one result Table.

```mermaid
flowchart LR
  inputs[Input nodes] --> roll[Asset roll-forward]
  inputs --> alloc[Allocation]
  roll --> aroll[Assets allocated]
  alloc --> aroll
  alloc --> aopex[Opex allocated]
  aroll --> bb[Building blocks]
  aopex --> bb
  inputs --> cv[Charge volumes]
  periods[Pricing periods] --> prices[Prices and revenue]
  bb --> prices
  cv --> prices
  prices --> pub[Published charges]
  prices --> conf[Confirmation]
  prices --> bup[What's in the price]
  bb --> bup
  prices --> cmp[Version comparison]
  bb --> cmp
  prices --> path[Price path and balance]
  prices --> rab[Residual RAB]
  prices --> wash[Capex timing wash-up]
  bb --> rab
```

| Node | Reads | Gives out | Built |
| --- | --- | --- | --- |
| `timegrid` | settings `firstFY`, `lastFY`, `yearEndMonth` | One row per financial year: year end, mid-year discount timing | Step 1 |
| `volumes` | datasets `traffic`, `versions`; settings `trafficVersion`, `yearEndMonth`; node `timegrid` | Passengers, movements and MCTOW by financial year, market and aircraft | Step 2 |
| `input:<dataset>` | one dataset (and `versions`) | Every version resolved, by financial year | Step 3 |
| `allocation` | node `input:allocators`, `timegrid` | Share from each starting node to each end point, with the route | Step 4 |
| `opex_forecast` | `input:opex`, `input:traffic`, `input:parameters`, `timegrid`, and dataset `opex_forecast` when loaded | Opex with the blank years after the input years forecast per pool (pax x CPI, CPI, flat or manual); read by `allocated:opex` | Step 5 |
| `allocated:<dataset>` | `input:<dataset>`, `allocation` | Costs spread along their pool's routes | Step 4 |
| `charge_volumes` | dataset `charges`, node `input:traffic` | Volume each charge is levied on | Step 4 |
| `periods` | settings `firstFY`, `lastFY`, `yearEndMonth`, `pricingPeriods`, `cashFlowTiming`, `revenueDaysBeforeYearEnd`, `expenditureDaysBeforeYearEnd` | Each year's pricing period, year in period, and the timing of its revenue, expenditure, opening and closing values | Step 5 |
| `asset_roll` | `input:assets`, `input:asset_classes`, `input:capex`, `input:parameters`; setting `firstYearDepreciation` | Opening, additions, revaluation, depreciation, disposals, closing and carried forward from straight line per asset line, under each version's asset charge profile | Step 5 |
| `allocated:asset_roll` | `asset_roll`, `allocation` | Asset values spread to end points | Step 5 |
| `building_blocks` | `allocated:opex`, `allocated:asset_roll`, `input:parameters`, and `allocated:other_revenue` when loaded | Revenue requirement (net of other revenue) and its parts per end point | Step 5 |
| `prices` | dataset `charges`, `building_blocks`, `charge_volumes`, `periods`, `input:parameters` (WACC, CPI, tilt), `input:past_prices` when loaded; settings `priceEscalation`, `firstFY`, `lastFY` and the timing settings (for charges with their own periods) | Price path, revenue and requirement per charge, its period and year; locked years keep their set price and known revenue | Step 5 |
| `published_charges` | dataset `published_charges`, node `prices` | Each published charge (e.g. passenger charge + levy) as the sum of its component prices, per version and year | Step 5 |
| `horizon_checks` | dataset `charges`, settings `firstFY`, `lastFY`, `pricingPeriods`, `asset_roll`, `opex_forecast`, `input:parameters` | Warnings (in the run report): truncated pricing periods, asset roll-forward or opex stopping before the last priced year | Step 5 |
| `price_build_up` | `prices`, `building_blocks` | Each charge's price per year split into Opex, Depreciation, Return on capital, Tax, Revaluation and Other revenue (chart C03) | Step 5 |
| `confirmation` | `prices`, `building_blocks`, `allocated:asset_roll`, `periods`, `input:parameters` | Per version, period and end point: PV of cash flows against the opening asset value, difference and pass (IRR = WACC) | Step 5 |
| `comparison` | dataset `versions`, `prices`, `building_blocks` | Each priced version against its base (parent, or nearest priced ancestor): price, revenue and requirement by block, with difference and % difference | Step 5 |
| `price_path` | `prices`, `periods`, `input:parameters` (WACC, CPI, tax rate), `input:price_paths` and `input:agreed_prices` when loaded | Per version, charge and year of the horizon: model and path price and revenue, the balance carried at the WACC (zero at the horizon end) and the after-tax carry-forward adjustment (chart C23) | Step 5 |
| `residual_rab` | dataset `charges`, `prices`, `building_blocks`, `allocated:asset_roll`, `periods`, `input:parameters` (WACC, CPI, tilt, tax rate); setting `priceEscalation` | Per version, charge and year of all pricing periods: one levelised price path across the periods, RAB* (the asset base that path leaves), implied depreciation and the deferral RAB* - straight-line RAB | Step 5 |
| `washup` | datasets `charges`, `versions`; `input:capex`, `input:assets`, `input:asset_classes`, `input:parameters`, `allocation`, `allocated:opex`, `timegrid`, `charge_volumes`, `periods`, `prices` (and `input:past_prices` when loaded); settings `washupThreshold`, `washupMinimumMove`, `washupExcludedGroups` | Each priced version against its base: the base's revenue re-run with qualifying projects commissioned when this version commissions them (together and one at a time), and each year's difference carried to the next period's start at the WACC (chart C14) | Step 5 |
| `average_price` | `prices` | Average price per passenger: passenger-charge revenue over passengers, by version and year | Charts (#42) |
| `cpi_index` | `input:parameters` (CPI), `timegrid` | CPI index, 1 in the first model year, by version and year | Charts (#48) |
| `opex_share` | dataset `charges`, `input:opex`, `allocated:opex` | Total and priced opex and the priced share, by version, year and division | Charts (#48) |
| `opex_per_passenger` | `opex_share`, `input:traffic`, `cpi_index` | Priced opex per passenger, nominal and in first-year dollars | Charts (#48) |

Money is in $000 throughout; prices are in dollars per unit of the charge's basis (passenger, tonne MCTOW, movement).
The pricing chain runs for each version that has a WACC (Actuals has none, so it is not priced).

Simplifications to revisit: capex earns no return until it is commissioned; tax depreciation equals regulatory
depreciation and losses are not carried forward; the WACC of a period's first year discounts the whole period.
