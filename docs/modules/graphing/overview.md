# Graphing: overview

**Takes in:** a result table and a chart spec (`src/contracts/chart.ts`): measure, x axis, split (a dimension, or a
hierarchy to drill into), filters, chart type.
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
beyond fold into "Other". Zoom with the mouse wheel, by dragging, or with the slider; the toolbar resets and saves PNG.
Every explorer chart has a Chart options panel (series, versions, years, index from a year, today's dollars, axis,
legend, Compare side by side), saved with the chart and in the page address; see [detail](detail.md).

Charts to add next, with a spec for each: [catalogue](catalogue.md).
Versions are compared, never added: with several versions on, each series is split into one series per version
(numbers table and CSV too). The chosen version is solid; the others are dashed (lines) or faded (bars) in the same
colour, each in its own stack.
