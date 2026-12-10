# aeroprice: system specification

Requirements for the product as a whole. Module requirements are in each module's `spec.md`.

- **DOC-001** Every requirement in a `spec.md` file SHALL name at least one test, and every requirement a test claims SHALL exist. Test: `tests/requirements.test.ts`.
- **ACC-001** The output hash of every calculation node on Southlake Regional SHALL equal the recorded golden hash; a change SHALL be accepted only by regenerating the golden file in the same change. Test: `tests/golden.test.ts`.
