# Graphing: specification

- **GRA-001** Chart data SHALL add up the measure by the x column and the series column with exact decimal sums, after filters, with categories and series in natural order (FY9 before FY10) independent of the browser's locale. Test: `tests/app.test.ts`.
- **GRA-002** A drill-down SHALL split by the hierarchy level below the chosen path and keep only rows on that path; a blank ragged level SHALL take the name of the nearest filled level above it. Test: `tests/app.test.ts`.
- **GRA-003** Chart data SHALL export as CSV with one row per category and one column per series. Test: `tests/app.test.ts`.
