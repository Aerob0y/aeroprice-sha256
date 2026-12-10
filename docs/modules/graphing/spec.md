# Graphing: specification

- **GRA-001** Chart data SHALL add up the measure by the x column and the series column with exact decimal sums, after filters, with categories and series in natural order (FY9 before FY10) independent of the browser's locale. Test: `tests/app.test.ts`.
- **GRA-002** A drill-down SHALL split by the hierarchy level below the chosen path and keep only rows on that path; a blank ragged level SHALL take the name of the nearest filled level above it. Test: `tests/app.test.ts`.
- **GRA-003** Chart data SHALL export as CSV with one row per category and one column per series. Test: `tests/app.test.ts`.
- **GRA-004** When the rows left after filters hold more than one version, and neither the x axis nor the series column is Version, chart data SHALL give one series per series value and version, each equal to that version's own sum, and SHALL never add values of different versions together; the numbers table and CSV export SHALL show the same separate series. Test: `tests/app.test.ts`.
- **GRA-005** With several versions shown, the chart SHALL draw every version of a series in that series' colour, the chosen version (the first selected, else Base) solid and the others dashed (lines) or faded (bars), each version in its own stack, and SHALL fold series beyond the eighth into "Other" separately for each version. Test: `tests/app.test.ts`.
