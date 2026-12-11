# aeroprice status
_Last updated: 2026-12-11 by Claude_

## Goal
A browser-only airport aeronautical pricing app: load an airport's inputs, build the regulated revenue requirement, set prices per charge, and compare pricing options side by side. Dummy data only (Southlake Regional).

## Plan
- [x] 1. Skeleton: contracts, engine core, starter nodes, golden tests, docs and protocols
- [x] 2. Southlake Regional dummy data with hierarchies and versions; CSV reader, column marking; xlsx templates
- [x] 3. Working app for inputs: upload, marking, hierarchies, cell edits, input charts with drill-down, encrypted save/open, engine in a worker
- [x] 3b. Asset classes with a group layer; capex Plan > Group > Stream > Project; allocation tree; charge volumes (PR #3)
- [x] 4. Pricing periods and timing; asset roll-forward; building blocks; price path and revenue per charge (PR #12)
- [ ] 5. Tilt switches, IRR confirmation, scenario comparison: built, in review (#13, #14, #15, #25 still backlog)
- [ ] 6. ComCom view and IRR proof: confirmation node built (#14); disclosure schedules are backlog #21
- [ ] 7. UI tabs and chart builder: tab sections, chart options panel, Key charts views built, in review
- [ ] 8. Save file, encryption, share files: older files upgrade on open (#17); share files are backlog #24
- [ ] 9. Licence server, free tier, trial week
- [ ] 10. First full run of the four protocols; independent check against the existing engines

## Done recently
- 2026-12-11: price bridge and capex against passengers (#46), capex moved between versions (#50), on `ai/all-lanes`
- 2026-12-11: everything below combined into one branch, `ai/all-lanes`, with clashing spec ids renumbered; 234 tests pass
- 2026-12-10: pricing chain: confirmation (#14), version comparison (#15), price split (#43), locked past years (#30), agreed price path (#33), residual RAB levelisation (#34), capex timing wash-up (#31) (PR #60)
- 2026-12-10: charges, timing and other revenue: days-before-year-end timing (#28), other revenue (#29), development levies (#35), category weights and published charges (#37), opex forecast and horizon warnings (#39) (PR #64)
- 2026-12-10: assets: first-year depreciation convention (#38), revaluation by pool (#36), asset charge profiles (#32, partly) (PR #63)
- 2026-12-10: chart house rules (#40), units (#11), totals (#8), cumulative (#5), FY grouping (#6), Download image (#7), rates not stacked (#9), tab sections (#10) (PR #61)
- 2026-12-10: Key charts views (#42, #44, #48, #49, #51, #52), change from baseline (#47), chart options panel (#41) (PR #62)
- 2026-12-10: mixed-state runs (#45) (PR #59)
- 2026-12-10: golden tests over the full chain (#18, PR #53), Windows CI and Node 24 Pages actions (#19, PR #54), tilt per version (#13, PR #55), older .aero files (#17, PR #56), versions never summed (#4, PR #57), engine cancel and per-node results (#16, PR #58)
- 2026-12-10: chart catalogue (PR #26) and pricing mechanics reference (PR #27)

## Left to do
- Next: review and merge tonight's work. Either merge the one combined PR from `ai/all-lanes`, or merge #26, #27, #53 to #58 first and then the lane PRs (#59 to #64); the combined branch also holds the fixes that make the lanes work together.
- Then: backlog #21 (ComCom disclosure schedules), #22 (return on WIP), #23 (tax depreciation and losses), #24 (signed share files), #25 (scenario comparison view)
- Then: step 9 (licence server) and step 10 (protocol run and independent check)

## Blockers and decisions for Michael
- Each lane PR has a "For Michael" section listing the choices made; the main ones:
- Tilt is a parameter per version (`Tilt`, `Tilt: <charge>`) rather than a column in `charges.csv` (#13).
- Older .aero files get new settings at their defaults; the banner only reports them (#17).
- #28: "182/182 days matches mid-year" can't hold exactly, because mid-year and end-year currently give identical prices. Should mid-year move to the cash-flow form? That would change Southlake results.
- #32: "CPI x the asset's own volume growth" is not built: which volume (passengers, MCTOW, movements) should drive it? Issue left open.
- #31: the wash-up pairs each version with its comparison base (Southlake shows Washup against Board).

## Screenshots
Results for Southlake Regional are in `tests/golden/southlake.json` (hashes per node and a readable price sample).
