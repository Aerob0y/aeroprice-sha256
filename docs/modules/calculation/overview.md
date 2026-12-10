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
```

| Node | Reads | Gives out | Built |
| --- | --- | --- | --- |
| `timegrid` | settings `firstFY`, `lastFY`, `yearEndMonth` | One row per financial year: year end, mid-year discount timing | Step 1 |
| `volumes` | datasets `traffic`, `versions`; settings `trafficVersion`, `yearEndMonth`; node `timegrid` | Passengers, movements and MCTOW by financial year, market and aircraft | Step 2 |
| `input:<dataset>` | one dataset (and `versions`) | Every version resolved, by financial year | Step 3 |
| `allocation` | node `input:allocators`, `timegrid` | Share from each starting node to each end point, with the route | Step 4 |
| `allocated:<dataset>` | `input:<dataset>`, `allocation` | Costs spread along their pool's routes | Step 4 |
| `charge_volumes` | dataset `charges`, node `input:traffic` | Volume each charge is levied on | Step 4 |
| `periods` | settings `firstFY`, `lastFY`, `pricingPeriods`, `cashFlowTiming` | Each year's pricing period, year in period, discount years | Step 5 |
| `asset_roll` | `input:assets`, `input:asset_classes`, `input:capex`, `input:parameters` | Opening, additions, revaluation, depreciation, disposals, closing per asset line | Step 5 |
| `allocated:asset_roll` | `asset_roll`, `allocation` | Asset values spread to end points | Step 5 |
| `building_blocks` | `allocated:opex`, `allocated:asset_roll`, `input:parameters` | Revenue requirement and its parts per end point | Step 5 |
| `prices` | dataset `charges`, `building_blocks`, `charge_volumes`, `periods`, `input:parameters` (WACC, CPI, tilt); setting `priceEscalation` | Price path, revenue and requirement per charge and year | Step 5 |
| `average_price` | `prices` | Average price per passenger: passenger-charge revenue over passengers, by version and year | Charts (#42) |
| `cpi_index` | `input:parameters` (CPI), `timegrid` | CPI index, 1 in the first model year, by version and year | Charts (#48) |
| `opex_share` | dataset `charges`, `input:opex`, `allocated:opex` | Total and priced opex and the priced share, by version, year and division | Charts (#48) |
| `opex_per_passenger` | `opex_share`, `input:traffic`, `cpi_index` | Priced opex per passenger, nominal and in first-year dollars | Charts (#48) |

Money is in $000 throughout; prices are in dollars per unit of the charge's basis (passenger, tonne MCTOW, movement).
The pricing chain runs for each version that has a WACC (Actuals has none, so it is not priced).

Simplifications to revisit: capex earns no return until it is commissioned; tax depreciation equals regulatory
depreciation and losses are not carried forward; the WACC of a period's first year discounts the whole period.
