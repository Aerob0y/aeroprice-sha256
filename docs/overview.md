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
| [Inputs](modules/inputs/overview.md) | CSV or xlsx, column marking | Datasets (Tables) and a list of issues | Step 3 |
| [Storage](modules/storage/overview.md) | App state, password | Encrypted `.aero` file, and back | Step 3 (audiences later) |
| [Engine core](modules/engine-core/overview.md) | Model state, calculation nodes | Result Table per node, run report | Step 1 |
| [Calculation](modules/calculation/overview.md) | Datasets and settings each node declares | Result Tables | Input nodes (step 3); pricing later |
| [Graphing](modules/graphing/overview.md) | Result Tables, chart spec | Charts, PNG and CSV export | Step 3 |
| [UI](modules/ui/overview.md) | App state, results | Edits to the app state | Step 3 |

The three shared contracts are in `src/contracts/`: `Table` (every dataset and result), `ModelState` (the single
source of truth) and `CalcNode` (a pure calculation step).

Further reading: [detail](detail.md), [specification](spec.md), [protocols](protocols/README.md).
[Pricing mechanics from the earlier engines](reference/pricing-mechanics.md) (timing by days, other revenue,
tilts, wash-ups, development charges): reference for calculation work, not requirements.
[NZ and Australian airport pricing](reference/airport-pricing/README.md) (Commerce Commission and ACCC rules, how each
airport prices, 26 foibles mapped to the mechanics reference): public research, reference only, not defaults.
