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
| `prices` | dataset `charges`, `building_blocks`, `charge_volumes`, `periods`, `input:parameters` (WACC, CPI, tilt); settings `priceEscalation`, `firstFY`, `lastFY` and the timing settings (for charges with their own periods) | Price path, revenue and requirement per charge, its period and year | Step 5 |
| `published_charges` | dataset `published_charges`, node `prices` | Each published charge (e.g. passenger charge + levy) as the sum of its component prices, per version and year | Step 5 |
| `horizon_checks` | dataset `charges`, settings `firstFY`, `lastFY`, `pricingPeriods`, `asset_roll`, `opex_forecast`, `input:parameters` | Warnings (in the run report): truncated pricing periods, asset roll-forward or opex stopping before the last priced year | Step 5 |

Money is in $000 throughout; prices are in dollars per unit of the charge's basis (passenger, tonne MCTOW, movement).
The pricing chain runs for each version that has a WACC (Actuals has none, so it is not priced).

Simplifications to revisit: capex earns no return until it is commissioned; tax depreciation equals regulatory
depreciation and losses are not carried forward; the WACC of a period's first year discounts the whole period.
