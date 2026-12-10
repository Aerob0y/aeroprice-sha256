# Inputs: overview

The Inputs module turns a user's file into a dataset the model can use. Files are read in the browser and never sent anywhere.

```mermaid
flowchart LR
  F[CSV file] --> P[Read cells as text] --> M[Apply column marking] --> H[Check hierarchies] --> T[Dataset Table]
  M --> R[Issues: errors and warnings]
  H --> R
```

**Takes in:** file text and a column marking (`src/contracts/marking.ts`): for each column, its role and type; and
the hierarchies built from dimension columns.
**Gives out:** a `Table` and a list of issues with row numbers. Any error means no Table.
**Must never:** calculate anything beyond parsing, type checks and unit conversion.

Built: CSV reading, marking, hierarchy checks. Next: xlsx reading, suggested marking from column names, the upload screen.
