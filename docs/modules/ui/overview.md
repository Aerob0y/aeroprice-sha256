# UI: overview

**Takes in:** the app state and the engine's results. **Gives out:** edits to the app state.
**Must never:** hold model values of its own, or change a result directly.

```mermaid
flowchart LR
  U[User action] --> E[Edit] --> S[New app state] --> I[Inputs: build datasets] --> W[Engine in a Web Worker] --> R[Results] --> V[Tabs and charts]
  S --> L[Edit log]
  S --> H[Undo history]
```

Tabs: Start (dummy airport, open a saved file, templates), Data (upload, columns, hierarchies, issues, cell edits),
one tab per dataset (explore and chart), Saved charts, Settings, Audit (last calculation, edit log).

The engine runs in a background thread. Each edit sends the model to it; an answer to an older edit is ignored.
Undo keeps the last 50 states. Run it locally with `npm run dev`.
