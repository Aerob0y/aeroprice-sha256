# aeroprice: product overview

aeroprice calculates airport aeronautical prices with the building-block method, from a client's own data files,
inside the browser. The same save file and engine version always give the same numbers.

## How data flows

```mermaid
flowchart LR
  Files[Files: CSV or xlsx, local] --> Inputs
  Inputs -->|datasets| State[Model state]
  UI -->|edits| State
  State --> Storage --> Save[.aero save file]
  State --> Engine[Engine core]
  Engine --> Calc[Calculation nodes]
  Calc -->|result tables| Graphing --> UI
```

## Modules

| Module | Takes in | Gives out | Built |
| --- | --- | --- | --- |
| [Inputs](modules/inputs/overview.md) | File bytes, column marking | Datasets (Tables) and a validation report | Step 3 |
| [Storage](modules/storage/overview.md) | Model state, password, audience | Encrypted `.aero` file, and back | Step 8 |
| [Engine core](modules/engine-core/overview.md) | Model state, calculation nodes | Result Table per node, run report | Step 1 (this) |
| [Calculation](modules/calculation/overview.md) | Datasets and settings each node declares | Result Tables | Step 1 started |
| [Graphing](modules/graphing/overview.md) | Result Tables, chart spec | Charts, PNG/SVG/CSV export | Step 7 |
| [UI](modules/ui/overview.md) | Model state, results | Edits to the model state | Step 7 |

The three shared contracts are in `src/contracts/`: `Table` (every dataset and result), `ModelState` (the single
source of truth) and `CalcNode` (a pure calculation step).

Further reading: [detail](detail.md), [specification](spec.md), [protocols](protocols/README.md).
