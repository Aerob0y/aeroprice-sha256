# UI and model state: specification

- **STATE-001** Every change to the model SHALL be an edit that produces a new state without changing the old one, and SHALL be recorded in the edit log. Test: `tests/app.test.ts`.
- **STATE-002** An edit naming a dataset, row or column that does not exist, or adding a dataset under a name in use, SHALL be refused with a message. Test: `tests/app.test.ts`.
- **STATE-003** Datasets SHALL be built from each source's raw cells and marking by the Inputs module; a dataset with errors SHALL be left out of the model and its issues shown. Test: `tests/app.test.ts`.
