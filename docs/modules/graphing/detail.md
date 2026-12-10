# Graphing: detail

## Key charts (catalogue views)

The **Key charts** tab draws the named charts of the [catalogue](catalogue.md) as ready-made views on the engine's
results. One version picker and one baseline picker at the top apply to every view; each view keeps Export CSV and
Show numbers.

How they are built:

- `src/graphing/views.ts` holds the pure part: the chart spec of each view and any regrouping of rows, always with
  the same exact sums and filters as `aggregate`. Ratios, indexes and splits are model values and come from
  calculation nodes, never from here.
- `src/app/components/Views.tsx` holds the views themselves. Marks that ECharts draws on top of the shared chart
  style (period lines, a line over a stack, a right axis, hatching) are added through the chart's `decorate` hook, so
  the shared chart code (`Chart.tsx`, `Explorer.tsx`, `aggregate.ts`) stays as it is apart from that hook and a
  `fold` switch.
- Requirement ids of the views are grouped by chart family (`GRA-PRICE-`, ...) rather than continuing `GRA-006`, so
  lanes adding other chart rules in parallel do not take the same numbers.

### Prices (C01, C02; #42)

- **Price per unit** shows one basis at a time (picker: Passengers, MCTOW, Movements), so a passenger price and a
  per-tonne landing price never share an axis. The y axis does not start at zero.
- Period boundaries are a dotted, labelled vertical line at the first year of each period, taken from the `Period`
  column of the result shown (`prices` or `average_price`), not from the `periods` node, so the view needs no extra
  result.
- **Average price per passenger** comes from the calculation node `average_price` (CALC-AVG-001): the catalogue
  left open whether this ratio is computed in graphing; it is kept out of graphing, as the module rule says. It is in
  dollars per passenger (revenue is in $000, so 1000 x revenue / passengers).
- `aggregate` sums with decimal.js at its default 20 significant digits, so a single value shown can differ from the
  result table after the 20th digit. Not changed here (shared code); noted for a later fix.

### Required revenue (C04; #44)

- The view combines one sum per block (`buildingBlocksData`) rather than a new node: each block is a fact column of
  `building_blocks`, so the chart is still sums and filters. Revaluation is already negative in the result, so it
  stacks below zero; the requirement is a dark line on top, and the baseline's requirement a dashed line.
- Default scope is all priced end points; the picker lists every end point in the result, including ones no charge
  recovers (Southlake: Commercial), so their requirement can be looked at too.
- "Adds up exactly" is checked to 1e-12 rather than digit for digit, because `aggregate` rounds each sum to 20
  significant digits (see above).
- Only the chosen version's blocks are stacked; the baseline is shown as its requirement line only, so two stacks
  never sit on top of each other.
