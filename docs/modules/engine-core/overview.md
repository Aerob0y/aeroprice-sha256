# Engine core: overview

The engine core runs the calculation nodes in the right order and skips any node whose inputs have not changed.
It holds no pricing logic.

```mermaid
flowchart TD
  S[Model state] --> H{Input hash changed?}
  H -->|yes| R[Run node] --> C[Cache result and output hash]
  H -->|no| U[Reuse cached result]
  C --> N[Next node in order]
  U --> N
```

**Takes in:** the list of calculation nodes (once), then a model state on each run.
**Gives out:** one result Table per node, and a run report listing which nodes ran and which were reused.
