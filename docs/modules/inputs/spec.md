# Inputs: specification

- **INP-CSV-001** The CSV reader SHALL read RFC 4180 files: comma separated, double-quoted fields containing commas, line breaks or `""` escaped quotes, CRLF or LF line ends and an optional byte-order mark; and SHALL refuse a file with an unclosed quote. Test: `tests/inputs.test.ts`.
- **INP-MARK-001** Applying a marking SHALL convert each marked column to its type (string, whole number, exact decimal text, ISO date), treat a blank cell as empty, accept thousands separators in numbers, and leave out ignored columns. Test: `tests/inputs.test.ts`.
- **INP-MARK-002** An invalid date, a value that is not a number in a number column, or a row with the wrong number of cells SHALL be an error naming the file row (header = row 1) and column; any error SHALL mean no Table is produced. Test: `tests/inputs.test.ts`.
- **INP-MARK-003** A marked column missing from the file SHALL be an error; a column in the file that is not marked SHALL be a warning. Test: `tests/inputs.test.ts`.
- **INP-HIER-001** A hierarchy member SHALL be identified by its path of non-blank levels from the top, so blank lower levels (ragged hierarchies) are allowed and a name may repeat under different parents. Test: `tests/inputs.test.ts`.
- **INP-HIER-002** A row with a blank top level, or a blank level above a filled level, SHALL be an error. Test: `tests/inputs.test.ts`.
- **INP-HIER-003** Every hierarchy level SHALL be a dimension column. Test: `tests/inputs.test.ts`.
- **INP-SUG-001** On upload the app SHALL suggest a marking: `Version` as a dimension; Description, Notes or Comment ignored; a column of ISO dates as the date (later date columns as attributes); whole numbers as integer facts; other numbers as decimal facts; anything else as a dimension. Test: `tests/app.test.ts`.
