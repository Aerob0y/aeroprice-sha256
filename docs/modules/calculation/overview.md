# Calculation: overview

The calculation module is a set of nodes, each a pure function from declared inputs to one result Table.

```mermaid
flowchart LR
  timegrid[Time grid] --> volumes[Volumes]
  volumes -.-> later[Assets, opex, allocation, building blocks, price path, ComCom: steps 4 to 6]
  timegrid -.-> later
```

| Node | Reads | Gives out | Built |
| --- | --- | --- | --- |
| `timegrid` | settings `firstFY`, `lastFY`, `yearEndMonth` | One row per financial year: year end, mid-year discount timing | Step 1 |
| `volumes` | datasets `traffic`, `versions`; settings `trafficVersion`, `yearEndMonth`; node `timegrid` | Passengers, movements and MCTOW by financial year, market and aircraft | Step 2 |
