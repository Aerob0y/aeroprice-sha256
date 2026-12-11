# Graphing: overview

**Takes in:** a result table and a chart spec (`src/contracts/chart.ts`): measure, x axis, split (a dimension, or a
hierarchy to drill into), filters, chart type, an optional baseline version and running total.
**Gives out:** chart data (exact sums as text), drawn with ECharts, and CSV and PNG exports.
**Must never:** compute model values beyond sums and filters for display.

```mermaid
flowchart LR
  T[Result table] --> A[aggregate: filter, drill, sum] --> D[Chart data] --> C[ECharts]
  D --> CSV[CSV export]
  C --> PNG[PNG export]
  C -->|click a bar| S[New spec, one level down] --> A
```

Charts use Arial, no gridlines, the legend below the plot, and eight fixed categorical colours; a ninth series and
beyond fold into "Other". Zoom with the mouse wheel, by dragging, or with the slider; the toolbar resets. The subtitle says what the chart
shows (unit, versions, drill path, filters). "Download image" saves a PNG or SVG at a chosen size with that context and
a source line; "Download data (CSV)" saves the numbers drawn.
Every explorer chart has a Chart options panel (series, versions, years, index from a year, today's dollars, axis,
legend, Compare side by side), saved with the chart and in the page address; see [detail](detail.md).

Versions are compared, never added: with several versions on, each series is split into one series per version
(numbers table and CSV too). The chosen version is solid; the others are dashed (lines) or faded (bars) in the same
colour, each in its own stack.

House rules for every chart (catalogue C00): a negative bar keeps its series' fill; a series keeps its colour when
filters remove others, and the class groups (Terminal, Commercial, Landside, Corporate, Airfield, Utilities) have
fixed colours; "Other" is grey. A baseline version, picked next to the chart type, is drawn as a thinner dashed line in
each series' colour, left out of the legend and named in the subtitle. Units are shown in words and scaled per axis ($m, $k, $; $ or cents; % with enough decimals);
rows in different units (charge bases) are never stacked. Stacked bars show their total on top; the numbers table
has Total rows and a Total column, and "–" marks an empty cell. "Cumulative" turns every series into a running total
along the x axis. A date column (e.g. Commissioning date) is grouped by financial year wherever it is used.
Rates and shares are shown in % and never stacked or totalled by default; "All years" values sit on their own line,
not among the years. Parameters show each parameter in its own unit, with a small chart for those that change by year.
Choices made: [detail](detail.md).

Charts to add next, with a spec for each: [catalogue](catalogue.md).
