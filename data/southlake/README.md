# Southlake Regional: dummy airport

A fictional airport, broadly the shape of a mid-sized New Zealand airport: about 2.9 million passengers, domestic
jet, domestic turboprop and international services, a terminal expansion in two stages, and a June year end. The
files are small on purpose (under 100 rows each) so development stays fast. Amounts are NZD thousands.

`marking.json` is the column marking a user would make on upload; `settings.json` holds the default settings.
The same data is in `templates/southlake-templates.xlsx`, one sheet per file.

| File | Hierarchy | What it holds |
| --- | --- | --- |
| `versions.csv` | Version > Parent | Actuals > Base > Board > Washup, and High pax as a second child of Base |
| `traffic.csv` | Market > Aircraft | Passengers, movements, MCTOW by airline, FY2026 to FY2032 |
| `opex.csv` | Division > Department > Cost centre | Operating costs by cost centre, with the pool each belongs to |
| `capex.csv` | Programme > Project > Component | Capital plan with asset class, pool and commissioning date |
| `assets.csv` | (by asset) | Opening asset register at 30 June 2026 |
| `asset_classes.csv` | Class group > Asset class | Lives and depreciation method |
| `allocators.csv` | | Shares of each pool going to each till, by year |
| `parameters.csv` | | WACC, tax rate, CPI |
| `charges.csv` | | The four charges and what volume each is priced on |

## Edge cases built in

| Edge case | Where |
| --- | --- |
| Version inheritance three deep, plus a sibling branch | `versions.csv` |
| A child that overrides only some rows (High pax: domestic jet only) | `traffic.csv` |
| A timing move done with zero rows, and a changed commissioning date | `capex.csv`, Washup |
| A cost change in a child version | `capex.csv`, Board |
| An undated value overridden by a child (WACC) | `parameters.csv`, Board |
| Monthly actuals alongside annual rows | `traffic.csv`, Airline A domestic jet FY2026 |
| A year with zero passengers | `traffic.csv`, turboprop FY2031 |
| A new airline from FY2029 | `traffic.csv`, Airline C |
| Ragged hierarchy (two levels in a three-level hierarchy) | `opex.csv` Corporate > Insurance; `capex.csv` Runway reseal, Land purchase |
| The same name under different parents | `capex.csv`, Fitout under stage 1 and stage 2 |
| Negative amounts | `opex.csv` utilities recharge; `capex.csv` fitout credit |
| A cost centre that starts part way through | `opex.csv`, Stage 1 operating costs from FY2030 |
| Land, not depreciated, no life | `assets.csv`, `asset_classes.csv` |
| A fully depreciated asset still in use | `assets.csv`, A004 |
| An asset with one year of life left | `assets.csv`, A010 |
| A disposal inside the horizon | `assets.csv`, A005 baggage system |
| A commercial-only project (no aero share) | `capex.csv`, Hotel site servicing |
| Allocator shares that change part way through | `allocators.csv`, Terminal from FY2030 |
| Undated allocator rows that apply to every year | `allocators.csv`, Airfield, Common, Commercial |
| A charge with a blank dimension meaning "all" | `charges.csv`, International (all aircraft), Airfield landing |
