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
| `input:<dataset>` | one dataset (and `versions`) | Every version resolved, by financial year | Step 3 |
| `allocation` | node `input:allocators`, `timegrid` | Share from each starting node to each end point, with the route | Step 4 |
| `allocated:<dataset>` | `input:<dataset>`, `allocation` | Costs spread along their pool's routes | Step 4 |
| `charge_volumes` | dataset `charges`, node `input:traffic` | Volume each charge is levied on | Step 4 |
