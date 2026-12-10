# Status

| Step | What | State |
| --- | --- | --- |
| 1 | Skeleton: contracts, engine core, two starter nodes, golden tests, docs and protocols | Done (main) |
| 2 | Southlake Regional dummy data with hierarchies and versions; CSV reader, column marking; xlsx templates | Done |
| 3 | Working app for inputs: upload CSV/xlsx, marking, hierarchies, cell edits, input charts with drill-down, encrypted save/open, engine in a worker | Done |
| 3b | ZQN-style asset classes with a group layer; capex Plan > Group > Stream > Project; allocation tree of any depth; charge volumes (passenger, MCTOW landing by weight band, peak, GA, helicopter) | In review |
| 4 | Pricing periods and cash-flow timing; asset roll-forward (existing assets + commissioned capex, revaluation, disposals); assets allocated; building blocks per end point; price path and revenue per charge (PV of revenue = PV of requirement) | In review |
| 5 | Tilt switches, IRR confirmation, scenario comparison views | |
| 6 | ComCom view and IRR proof | |
| 7 | UI tabs and chart builder | |
| 8 | Save file, encryption, share files | |
| 9 | Licence server, free tier, trial week | |
| 10 | First full run of the four protocols; independent check against the existing engines | |

Decided: TypeScript. Open: version 1 scope, a small licence server.

Chart catalogue: `docs/modules/graphing/catalogue.md` lists 26 charts and chart features to add (from the older Python engine), each with a spec, data source and what it needs first.

Reviewer agents (Form, Functionality, Accuracy, Security) live in `.claude/agents/` and raise issues labelled `ai:inbox`; see `docs/protocols/reviewers.md` and `AI-WORKFLOW.md`.
GitHub Pages: `.github/workflows/pages.yml` deploys main to https://aerob0y.github.io/aeroprice/ (public repo, dummy data only).
