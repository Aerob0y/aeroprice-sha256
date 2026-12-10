# aeroprice

Airport aeronautical pricing that runs entirely in the browser. Client data is read from files on the user's
machine, calculated there, and saved back as an encrypted file. Nothing about a client's data is sent to a server.

Status: **step 3**. A working app for inputs: upload, column marking, hierarchies, inherited versions, input charts
with drill-down, and encrypted save and open. No pricing yet. See [STATUS.md](STATUS.md) and the [product plan](docs/overview.md).

## Run the app

```
npm install
npm run dev         # then open the address it prints, usually http://localhost:5173
```

`npm run build` makes a static copy in `dist/` that can be hosted anywhere.

## Run the checks

```
npm install
npm test            # all tests, including golden results and requirement traceability
npm run typecheck   # strict TypeScript check
npm run templates   # rebuild templates/southlake-templates.xlsx from data/southlake/*.csv
```

## Where things are

| Folder | What it holds |
| --- | --- |
| `src/contracts/` | The shapes modules exchange: `Table`, `ModelState`, `CalcNode` |
| `src/engine/` | Engine core: dependency graph, input hashing, caching |
| `src/calc/` | Calculation nodes, one file per node, pure functions only |
| `src/inputs/` | Inputs module: CSV reader, column marking, hierarchy checks |
| `data/southlake/` | Southlake Regional, the fictional demo airport (CSV, marking, settings) |
| `templates/` | Downloadable xlsx template built from the Southlake files |
| `tests/` | Tests; `tests/golden/` holds recorded results |
| `docs/` | Documentation: product, then one folder per module; each has overview, detail and spec |
| `docs/protocols/` | The Functionality, Form, Accuracy and Security protocols |

## Rules that keep results identical

- Calculation nodes read only what they declare, and never the clock, random numbers, locale or network (enforced by `tests/purity.test.ts`).
- Decimals use the single configuration in `src/calc/decimal.ts` and cross module boundaries as strings.
- Every sum sorts its keys first; results never depend on row order.
- A change to any golden result fails the build until it is accepted with `npm run golden:update` and explained.
