# Inputs: overview (planned, step 3)

**Takes in:** file bytes (CSV or xlsx) and the user's column marking: one date column, dimension columns, fact
columns with units, ignored columns, and hierarchies built from dimensions.
**Gives out:** a dataset as a `Table` with a content hash, and a validation report (errors block use, warnings do not).
**Must never:** calculate anything beyond parsing, type checks and unit conversion. Files never leave the browser.
