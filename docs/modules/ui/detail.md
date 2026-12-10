# UI: detail

Choices made where an issue left room for more than one reading. Each is listed for Michael in the pull request.

## Tab bar sections (#10)

- **Two rows, not labels in one row:** the top row holds Start, the three sections (with a count of their tabs) and,
  on the right, Data, Saved charts, Settings and Audit; the chosen section's tabs sit on a second row labelled with the
  section's name. One row cannot hold 16 tabs (25 once the pricing and chart lanes land) at 1024 px. Both rows wrap
  instead of scrolling. A section opens on the tab last used in it, else its first.
- **Asset roll-forward and Assets allocated** sit under Pricing (they feed the building blocks), not Allocation.
- **Later results** (e.g. "What's in the price", average price, price path from the pricing and chart lanes) land in
  Pricing, after the known ones; their ids are already in the order list. A "Key charts" page (chart lane) belongs on
  the top row next to Start, as a page of its own.
