# Calculation: specification

- **CALC-001** Files in `src/calc/` SHALL NOT read the clock, random numbers, locale settings, the network or the environment, and SHALL NOT use `Math` functions that may differ between engines. Test: `tests/purity.test.ts`.
- **CALC-TIME-001** `timegrid` SHALL give one row per financial year from `firstFY` to `lastFY` inclusive, with `yearIndex` from 0, `yearEnd` the last day of `yearEndMonth`, and `discountYears` equal to `yearIndex + 0.5`. Test: `tests/nodes.test.ts`.
- **CALC-TIME-002** A date SHALL belong to the financial year ending in its calendar year if its month is on or before `yearEndMonth`, and to the next financial year otherwise. Test: `tests/nodes.test.ts`.
- **CALC-VOL-001** `volumes` SHALL sum `Passengers`, `Movements` and `MCTOW` of the `trafficVersion` traffic (inheritance applied) by financial year, `Market` and `Aircraft`, for financial years inside the time grid only, sorted by those keys. Test: `tests/nodes.test.ts`.
- **CALC-VOL-002** `volumes` SHALL stop with an error if any counted `Passengers`, `Movements` or `MCTOW` value is not a whole number of zero or more. Test: `tests/nodes.test.ts`.
- **CALC-VER-001** The chain of a version SHALL list its ancestors from the top down, ending with the version itself. Test: `tests/versions.test.ts`.
- **CALC-VER-002** An unknown version, an unknown parent, a loop of parents, a version listed twice, or a data row whose version is not listed SHALL be an error. Test: `tests/versions.test.ts`.
- **CALC-VER-003** Resolving a version SHALL take each key's row from the nearest version in the chain that has it, where the key is the date and dimension columns other than `Version`; the `Version` column SHALL be dropped. Test: `tests/versions.test.ts`.
- **CALC-VER-004** Rows with the same key within one version SHALL be added together before inheritance is applied. Test: `tests/versions.test.ts`.
- **CALC-VER-005** A blank date SHALL be a key value of its own: an undated row is replaced only by an undated row. Test: `tests/versions.test.ts`.
- **CALC-VER-006** Attribute columns SHALL NOT be part of the key and SHALL be taken from the row that wins; rows added together that disagree on an attribute SHALL be an error. Test: `tests/versions.test.ts`.
- **CALC-IN-001** There SHALL be one input node per dataset that has at least one fact column, named `input:<dataset>`. Test: `tests/app.test.ts`.
- **CALC-IN-002** An input node SHALL resolve every listed version with inheritance (using the `versions` dataset if loaded, otherwise treating each version found as having no parent), convert dates to financial years, and add up rows by version, financial year and dimensions. Test: `tests/app.test.ts`.
- **CALC-IN-003** Rows with a blank date SHALL be labelled "All years". Test: `tests/app.test.ts`.
