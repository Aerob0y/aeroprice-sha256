# aeroprice: system specification

Requirements for the product as a whole. Module requirements are in each module's `spec.md`.

- **DOC-001** Every requirement in a `spec.md` file SHALL name at least one test, and every requirement a test claims SHALL exist. Test: `tests/requirements.test.ts`.
- **ACC-001** The output hash of every calculation node that `modelNodes` returns for Southlake Regional (the full pricing chain) SHALL equal the recorded golden hash in `tests/golden/southlake.json`, so that changing any Southlake input or node result fails it; a change SHALL be accepted only by regenerating the golden file (`npm run golden:update`) in the same change. Test: `tests/golden.test.ts`.
- **DATA-001** The Southlake Regional dummy data SHALL load with no errors, keep every file under 100 rows, and contain the edge cases listed in `data/southlake/README.md`. Test: `tests/southlake.test.ts`.
- **DATA-002** The downloadable xlsx templates SHALL hold the same rows as the Southlake CSV files, one sheet per dataset. Test: `tests/southlake.test.ts`.
