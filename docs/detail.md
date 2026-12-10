# aeroprice: detail

## The model state

Everything the model knows is in one `ModelState`: the datasets (as Tables, each with its hierarchies) and the
settings. Versions are data too: a `versions` dataset says which version inherits from which. A change from the
user produces a new model state; nothing else changes the model. Calculation reads the model state and never
writes to it.

## Tables

Every dataset and every result is a long table: one row per combination of dimensions, with fact columns. Columns
carry a role (date, dimension, attribute, fact), a type (string, integer, decimal, date) and, for facts, a unit. Decimals are
held as text such as `"0.5"` so no precision is lost between modules.

## Why results never vary

1. Each calculation node receives only what it declares, frozen so it cannot change it.
2. Nodes may not read the clock, random numbers, locale, network or environment.
3. Decimal maths uses one fixed precision (34 digits) and one rounding rule (half to even).
4. Sums sort their keys before adding, so row order in a file never matters.
5. Results are hashed with SHA-256 over a canonical JSON form; the golden tests record these hashes.

## Pricing method

The pricing method (building blocks, NPV = 0 price path, tilt options, allocation) is documented module by module as
each calculation node is built, starting at step 4. The reference used is the existing logic reference,
`Airport_Pricing_Model_Logic.md`, and the ComCom pricing schedules S17 to S20.
