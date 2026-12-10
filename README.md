# aeroprice

Airport aeronautical pricing that runs entirely in the browser. Client data is read from files on the user's
machine, calculated there, and saved back as an encrypted file. Nothing about a client's data is sent to a server.

Status: **step 1 of 10, skeleton**. The engine core and two starter calculation nodes work and are tested.
There is no user interface yet. See [STATUS.md](STATUS.md) and the [product plan](docs/overview.md).

## Run the checks

```
npm install
npm test            # all tests, including golden results and requirement traceability
npm run typecheck   # strict TypeScript check
```

## Where things are

| Folder | What it holds |
| --- | --- |
| `src/contracts/` | The shapes modules exchange: `Table`, `ModelState`, `CalcNode` |
| `src/engine/` | Engine core: dependency graph, input hashing, caching |
| `src/calc/` | Calculation nodes, one file per node, pure functions only |
| `src/fixtures/` | Southlake Regional, the fictional demo airport |
| `tests/` | Tests; `tests/golden/` holds recorded results |
| `docs/` | Documentation: product, then one folder per module; each has overview, detail and spec |
| `docs/protocols/` | The Functionality, Form, Accuracy and Security protocols |

## Rules that keep results identical

- Calculation nodes read only what they declare, and never the clock, random numbers, locale or network (enforced by `tests/purity.test.ts`).
- Decimals use the single configuration in `src/calc/decimal.ts` and cross module boundaries as strings.
- Every sum sorts its keys first; results never depend on row order.
- A change to any golden result fails the build until it is accepted with `npm run golden:update` and explained.
