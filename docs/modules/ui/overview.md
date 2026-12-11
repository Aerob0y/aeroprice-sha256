# UI: overview

**Takes in:** the app state and the engine's results. **Gives out:** edits to the app state.
**Must never:** hold model values of its own, or change a result directly.

```mermaid
flowchart LR
  U[User action] --> E[Edit] --> S[New app state] --> I[Inputs: build datasets] --> W[Engine in a Web Worker] --> R[Results] --> V[Tabs and charts]
  S --> L[Edit log]
  S --> H[Undo history]
```

Tabs: Start (dummy airport, open a saved file, templates), Key charts (ready-made views from the chart catalogue,
see `../graphing/detail.md`), on the top row next to Start; then one tab per result (explore and chart), grouped in
sections in the order the model flows: **Inputs** (Traffic, Opex, Capex, Assets, Asset classes, Parameters,
Allocators), **Allocation** (Allocation, Opex allocated, Capex allocated, Charge volumes) and **Pricing** (asset base,
building blocks, periods, prices, and any newer result); on the right, Data (upload, columns, hierarchies, issues, cell
edits), Saved charts, Settings, Audit (last calculation, edit log). The top row holds the sections; the chosen
section's tabs are on a second row, which wraps rather than scrolls. A section opens on the tab last used in it.

Choices made: [detail](detail.md).

The engine runs in a background thread. Each edit sends the model to it; an answer to an older edit is ignored.
Undo keeps the last 50 states. Run it locally with `npm run dev`.
