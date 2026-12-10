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

## Volumes

Traffic rows for the selected version are assigned to a financial year from their date, kept only if the year is
inside the model horizon, and summed by year and charge unit. Passenger counts must be whole numbers of zero or
more; anything else stops the run with a message naming the problem.
