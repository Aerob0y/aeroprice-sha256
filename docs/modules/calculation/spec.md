# Calculation: specification

- **CALC-001** Files in `src/calc/` SHALL NOT read the clock, random numbers, locale settings, the network or the environment, and SHALL NOT use `Math` functions that may differ between engines. Test: `tests/purity.test.ts`.
- **CALC-TIME-001** `timegrid` SHALL give one row per financial year from `firstFY` to `lastFY` inclusive, with `yearIndex` from 0, `yearEnd` the last day of `yearEndMonth`, and `discountYears` equal to `yearIndex + 0.5`. Test: `tests/nodes.test.ts`.
- **CALC-TIME-002** A date SHALL belong to the financial year ending in its calendar year if its month is on or before `yearEndMonth`, and to the next financial year otherwise. Test: `tests/nodes.test.ts`.
- **CALC-VOL-001** `volumes` SHALL sum `Passengers` for rows whose `Version` equals `trafficVersion`, by financial year and `Unit`, for financial years inside the time grid only, sorted by year then unit. Test: `tests/nodes.test.ts`.
- **CALC-VOL-002** `volumes` SHALL stop with an error if any counted `Passengers` value is not a whole number of zero or more. Test: `tests/nodes.test.ts`.
