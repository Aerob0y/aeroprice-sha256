# Southlake Regional: dummy airport

A fictional airport, broadly the shape of a mid-sized New Zealand airport: about 2.9 million passengers, domestic
jet, domestic turboprop and international services, general aviation and helicopters, a terminal expansion in two
stages, and a June year end. Asset classes follow ZQN's, grouped one level up. The files are small on purpose
(under 150 rows each) so development stays fast. Amounts are NZD thousands.

`marking.json` is the column marking a user would make on upload; `settings.json` holds the default settings.
The same data is in `templates/southlake-templates.xlsx`, one sheet per file.

| File | Hierarchy | What it holds |
| --- | --- | --- |
| `versions.csv` | Version > Parent | Actuals > Base > Board > Washup, with High pax and Tilt -2% as further children of Base |
| `traffic.csv` | Market > Aircraft | Passengers, movements, MCTOW by airline, weight band and time band (peak, off-peak), FY2026 to FY2032 |
| `opex.csv` | Division > Department > Cost centre | Operating costs by cost centre, with the allocation pool each starts in |
| `other_revenue.csv` | Group > Line | Other regulated revenue that is not a priced charge (airline leases, agency rental, GA parking and hangar fees), with its pool; netted off what the charges recover |
| `opex_forecast.csv` | | How each pool's opex is forecast after the input years (pax x CPI, CPI, flat or manual) and from which year |
| `capex.csv` | Plan > Group > Stream > Project, and Class group > Asset class | Capital plan with pool and commissioning date |
| `assets.csv` | Class group > Asset class | Opening asset register at 30 June 2026 |
| `asset_classes.csv` | Class group > Asset class | ZQN's asset classes under six groups: life, method, revalued or not |
| `allocators.csv` | From > To, any depth | Pools (Airfield, Floorplate, Terminal Services, Corporate, Commercial) through tills to end points such as Helicopters or Domestic Jet |
| `parameters.csv` | | WACC, tax rate, CPI, price tilt |
| `charges.csv` | | Nine charges: passenger by market, landing by weight band on MCTOW, a peak movement surcharge, GA and helicopter landings, and a baggage development levy with its own period, first charge year and asset-growth profile; each names the end point it recovers (a Weight column, blank here, prices charges on one weighted unit) |
| `published_charges.csv` | | Published passenger charges assembled from priced charges: each market's passenger charge plus the baggage development levy |

## Edge cases built in

| Edge case | Where |
| --- | --- |
| Version inheritance three deep, plus a sibling branch | `versions.csv` |
| A child that overrides only some rows (High pax: domestic jet only) | `traffic.csv` |
| A timing move done with zero rows, and a changed commissioning date | `capex.csv`, Washup |
| A cost change in a child version | `capex.csv`, Board |
| An undated value overridden by a child (WACC) | `parameters.csv`, Board |
| A pricing option that differs only by version (tilt) | `parameters.csv`, Tilt -2% |
| Monthly actuals alongside annual rows | `traffic.csv`, Airline A domestic jet FY2026 |
| A year with zero passengers | `traffic.csv`, turboprop FY2031 |
| A new airline from FY2029 | `traffic.csv`, Airline C |
| Ragged hierarchy (two levels in a three-level hierarchy) | `opex.csv` Corporate > Insurance |
| Two hierarchies on one dataset, one four levels deep | `capex.csv` |
| The same name under different parents | `capex.csv`, Technology stream under Terminal and Corporate |
| Negative amounts | `opex.csv` utilities recharge; `capex.csv` fitout credit (added to the same project line) |
| A cost centre that starts part way through | `opex.csv`, Stage 1 operating costs from FY2030 |
| Land, not depreciated, no life | `assets.csv`, `asset_classes.csv` |
| A fully depreciated asset still in use | `assets.csv`, A005 |
| An asset with one year of life left | `assets.csv`, A011 |
| A disposal inside the horizon | `assets.csv`, A006 baggage system |
| A commercial-only project (no aero share) | `capex.csv`, Non-Aeronautical Land |
| Allocation four steps deep | `allocators.csv`, Corporate > Airfield > Airfield till > General aviation > Helicopters |
| A pool that feeds other pools | `allocators.csv`, Corporate into Airfield and Floorplate |
| Allocator shares that change part way through | `allocators.csv`, Floorplate from FY2030 |
| Undated allocator rows that apply to every year | `allocators.csv`, all except Floorplate |
| A child version that changes an allocator | `allocators.csv`, Board: more airfield to general aviation (all other allocator rows sit in Actuals, the root version, so every version inherits them) |
| Movements with no passengers | `traffic.csv`, general aviation and helicopters |
| Traffic split by time band, and rows with no time band | `traffic.csv`, jets split peak and off-peak; turboprop and monthly actuals not |
| A charge with blank attributes meaning "all" | `charges.csv`, International (all aircraft), landing by weight band |
| An end point no charge recovers (the non-aeronautical sink) | `allocators.csv` Commercial |
| A development levy on its own pool and period, starting part way through it | `charges.csv` Baggage development levy; `capex.csv` 1.4.01-1.4.02 in pool Baggage levy (no allocator rows) |
