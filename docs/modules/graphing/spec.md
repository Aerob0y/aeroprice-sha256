# Graphing: specification

- **GRA-001** Chart data SHALL add up the measure by the x column and the series column with exact decimal sums, after filters, with categories and series in natural order (FY9 before FY10) independent of the browser's locale. Test: `tests/app.test.ts`.
- **GRA-002** A drill-down SHALL split by the hierarchy level below the chosen path and keep only rows on that path; a blank ragged level SHALL take the name of the nearest filled level above it. Test: `tests/app.test.ts`.
- **GRA-003** Chart data SHALL export as CSV with one row per category and one column per series. Test: `tests/app.test.ts`.
- **GRA-004** When the rows left after filters hold more than one version, and neither the x axis nor the series column is Version, chart data SHALL give one series per series value and version, each equal to that version's own sum, and SHALL never add values of different versions together; the numbers table and CSV export SHALL show the same separate series. Test: `tests/app.test.ts`.
- **GRA-005** With several versions shown, the chart SHALL draw every version of a series in that series' colour, the chosen version (the first selected, else Base) solid and the others dashed (lines) or faded (bars), each version in its own stack, and SHALL fold series beyond the eighth into "Other" separately for each version. Test: `tests/app.test.ts`.

## Key charts (catalogue views)

- **GRA-PRICE-001** The "Price per unit" view SHALL show one line per charge of the chosen basis of `prices.Price` by FY for the chosen version, and, when a baseline is chosen, the same charges in the baseline version as their own series drawn dashed (GRA-005). Test: `tests/views.test.ts`.
- **GRA-PRICE-002** Price views SHALL mark the first year of each pricing period with a labelled vertical line, drawn once per chart. Test: `tests/views.test.ts`.
- **GRA-PRICE-003** The "Average price per passenger" view SHALL chart `average_price` (CALC-AVG-001) by FY, one line per version shown, with data labels on the first year of each pricing period for the chosen version only. Test: `tests/views.test.ts`.
- **GRA-RR-001** The "Required revenue by building block" view SHALL stack Opex, Depreciation, Return on capital, Tax and Revaluation (below zero) of `building_blocks` for the chosen version and end points, with the revenue requirement of the same rows as a line that the stack adds up to in every year (within the 20 significant digits chart data carries), and the baseline's requirement dashed when a baseline is chosen. Test: `tests/views.test.ts`.
- **GRA-RR-002** The view SHALL show the priced end points (those a charge recovers) by default, and only the chosen end point when one is picked. Test: `tests/views.test.ts`.
- **GRA-OPEX-001** The "Opex by division" view SHALL, with "Priced opex" chosen, sum only `allocated:opex` rows whose end point is recovered by a charge, and with "All opex" sum `input:opex`, split by the Cost structure hierarchy with click-to-drill (GRA-002). Test: `tests/views.test.ts`.
- **GRA-OPEX-002** The "Priced share of opex" view SHALL chart `opex_share` Priced share (CALC-OPX-001) by FY, one line per division, in percent, with a gap where a division has no opex. Test: `tests/views.test.ts`.
- **GRA-OPEX-003** The "Opex per passenger" view SHALL chart, for the chosen version, `opex_per_passenger` (CALC-OPX-002) opex per passenger nominal (solid) and in first-year dollars (dashed), and priced opex in first-year dollars on a right axis. Test: `tests/views.test.ts`.
