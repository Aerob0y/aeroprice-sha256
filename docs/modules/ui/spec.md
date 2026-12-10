# UI and model state: specification

- **STATE-001** Every change to the model SHALL be an edit that produces a new state without changing the old one, and SHALL be recorded in the edit log. Test: `tests/app.test.ts`.
- **STATE-002** An edit naming a dataset, row or column that does not exist, or adding a dataset under a name in use, SHALL be refused with a message. Test: `tests/app.test.ts`.
- **STATE-003** Datasets SHALL be built from each source's raw cells and marking by the Inputs module; a dataset with errors SHALL be left out of the model and its issues shown. Test: `tests/app.test.ts`.
- **UI-001** The tab bar SHALL group the result tabs into labelled sections in the order the model flows: Inputs (Traffic, Opex, Capex, Assets, Asset classes, Parameters, Allocators), Allocation (Allocation, Opex allocated, Capex allocated, Charge volumes) and Pricing (the asset base, building blocks, periods, prices, then any other result), with Start first and Data, Saved charts, Settings and Audit on the right; the chosen section's tabs SHALL show on a second row that wraps, so every tab is reachable at 1024 px without scrolling sideways. Test: `tests/app.test.ts`.
