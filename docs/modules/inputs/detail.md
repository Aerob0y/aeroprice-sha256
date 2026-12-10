# Inputs: detail

## Column roles

| Role | Meaning | Example |
| --- | --- | --- |
| date | When the row applies. At most one per file. May be blank for values that apply to every year. | `Date` |
| dimension | Part of what identifies a row. | `Airline`, `Cost centre`, `Version` |
| attribute | A description carried with the row that is not part of its identity. A child version can change it. | `Asset class`, `Pool`, `Commissioning date` |
| fact | A number. Facts are what get added up. | `Passengers`, `Amount` |
| ignore | Not read. | `Description` |

Types are string, integer, decimal and date. Dates are `YYYY-MM-DD`. Numbers may have thousands separators;
decimals are kept as exact text (`"1500.5"`), never rounded through floating point. A blank cell is empty, not zero.

## Hierarchies

A hierarchy is an ordered list of dimension columns, top level first, for example Division > Department > Cost
centre. Each airport can have its own depth, names and number of hierarchies per dataset.

- A member is identified by its full path, so `Fitout` under stage 1 and `Fitout` under stage 2 are different.
- Ragged hierarchies are allowed: lower levels may be blank (`Corporate > Insurance`).
- A blank level with a filled level below it is an error, as is a blank top level.

## Versions

`Version` is an ordinary dimension in the data files. How versions inherit from each other is set by the
`versions` dataset (Version, Parent) and applied by calculation; see `docs/modules/calculation/detail.md`.
