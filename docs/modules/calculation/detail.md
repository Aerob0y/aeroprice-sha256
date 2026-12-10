# Calculation: detail

## Rules for every node

- Read only what is declared in `reads`. The engine passes nothing else.
- No clock, random numbers, locale, network, environment, or `Math` functions whose last digit can differ between JavaScript engines. Use `Decimal` from `src/calc/decimal.ts`.
- Sort keys before producing rows, so output never depends on input row order.
- Bump `version` whenever the logic changes.

## Time grid

A financial year is named by the calendar year it ends in. With a June year end, 1 July 2027 to 30 June 2028 is
FY2028. Dates are handled as ISO text (`YYYY-MM-DD`), never as JavaScript Date objects, so time zones cannot shift
a date into the wrong year. Discount timing is mid-year: 0.5 years for the first year, 1.5 for the second, and so on.

## Versions and inheritance

The `versions` dataset lists each version and its parent, for example Actuals > Base > Board > Washup, with High pax
as a second child of Base. A child holds only the rows that differ from its parent. To resolve a version:

1. List the chain from the top ancestor down to the version.
2. In each version, add up rows that share a key. The key is the date plus the dimension columns, not `Version`,
   attributes or facts.
3. Walk down the chain; a key's row in a lower version replaces the one above.

So Base holds the forecast and inherits past years from Actuals, Board changes only terminal stage 2's cost, and
Washup moves stage 2 a year later by giving the old years a zero row and the new years new rows. Attributes such as
the commissioning date are not part of the key, so Washup can also change the commissioning date. An undated row,
such as WACC, is replaced only by another undated row.

Each dataset picks its own version through a setting (`trafficVersion`, `capexVersion`, and so on), so a
scenario can combine, say, High pax traffic with the Washup capital plan.

## Volumes

Traffic for the selected version (inheritance applied) is assigned to a financial year from each row's date, kept
only if the year is inside the model horizon, and summed by year, market and aircraft. Monthly and annual rows can
sit in the same file. Passengers, movements and MCTOW must be whole numbers of zero or more.
