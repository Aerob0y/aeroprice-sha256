# Instructions for AI agents and developers

1. Read `docs/overview.md`, then the overview of the module you are changing.
2. Every behaviour is a numbered SHALL statement in a module's `spec.md`, and every statement has a test that names it with `(covers ID)`. Add or change the spec line and its test in the same change. `tests/requirements.test.ts` fails otherwise.
3. Modules talk only through the contracts in `src/contracts/`. Do not import one module's internals from another.
4. Calculation nodes in `src/calc/` are pure: no clock, randomness, locale, network, environment, or `Math` functions that differ between engines. Use `Decimal` from `src/calc/decimal.ts`.
5. When a node's logic changes, bump its `version`.
6. Do not change golden results silently. If a change is intended, run `npm run golden:update` and explain the change in the pull request.
7. No real client data (ZQN, DUD or any other airport) is ever committed here. Use Southlake Regional.
8. Keep `STATUS.md` current: what is built, what is next.
