# NZ and Australian airport pricing: research pack

_10 December 2026. Public sources only. Reference only: nothing here is a requirement until it is written as a SHALL
line in a module's `spec.md` with a test._

**Data rule.** Figures here are public, taken from regulators' and airports' published documents, so that aeroprice
can represent each airport's pricing behaviours. They are not client data and must not be used as defaults, test
data or golden results; the app and its tests still use Southlake Regional only. Treat any figure as a pointer to
the source, not as a decision to carry forward.

| File | What it covers |
| --- | --- |
| [nz-regulatory-framework.md](nz-regulatory-framework.md) | Commerce Commission (Part 4 ID, IMs, s 53B reviews, WACC), Airport Authorities Act / Civil Aviation Act 2023, 2025-26 policy changes |
| [nz-airports.md](nz-airports.md) | Auckland, Wellington, Christchurch, Queenstown, Dunedin and regional airports: method, charge structure, foibles |
| [au-regulatory-framework.md](au-regulatory-framework.md) | ACCC monitoring, Aeronautical Pricing Principles (and the 2026 revision), price notification, PC inquiries, Perth v Qantas |
| [au-airports.md](au-airports.md) | Sydney, Melbourne, Brisbane, Perth, Adelaide, Darwin, Western Sydney and regional airports |
| [sources.md](sources.md) | Every document found, with date, link and whether it was read |

## The short version

**NZ.** Airports set their own prices after consulting substantial customers at least every five years. Only
Auckland, Wellington and Christchurch are regulated, and only by information disclosure: after each price reset
the Commerce Commission tests the airport's target IRR against its WACC built from the input methodologies (CPI-
indexed RAB with revaluations as income, land at MVAU, dual till). Everyone else, including Queenstown and
Dunedin, is unregulated but tends to follow the same IMs. Regional council airports often recover only opex.

**Australia.** No price regulation. Charges come from confidential airline agreements or published standard
conditions. The ACCC monitors only Sydney, Melbourne, Brisbane and Perth and measures return on tangible aero
assets with revaluations stripped out ("line in the sand"). The Aeronautical Pricing Principles say revaluations
shouldn't lift prices unless airlines agree. Sydney's regional charges are capped at CPI. Pressure is building for
negotiate/arbitrate (ACCC, airlines) and the principles are being revised.

## Foibles aeroprice should be able to represent

Each row is a behaviour seen at a real airport. "Mechanics" refers to sections of
[pricing-mechanics.md](../pricing-mechanics.md). "Status" is my reading of that reference, not a check of the code.

| # | Foible | Seen at | Mechanics | Status in aeroprice |
| --- | --- | --- | --- | --- |
| 1 | IRR vs WACC test on day-count timing (148/182 days, XIRR) | AKL, WLG, CHC (ID template) | §1 | Mid-year/end-year only; day count planned |
| 2 | Target return set below WACC (explicit under-recovery, e.g. incentives excluded) | CHC 6.26% vs 6.65% | §2 | Needs a target-return input separate from WACC |
| 3 | IRR reported on both pricing asset base and total RAB | WLG 8.61% / 8.40%, CHC | §5, §14 | Check |
| 4 | CPI-indexed RAB with revaluations as income vs unindexed RAB | NZ IMs vs AKL pricing | §4 | Partly |
| 5 | Revaluations excluded from the asset base ("line in the sand") | ACCC (SYD, BNE), APPs | §4 | Not yet: add a switch |
| 6 | Tilted annuity depreciation with tilt factors per asset class | CHC (1.5%, 4.37%); Commission favours for AKL terminal | §9 | Planned (tilt switches) |
| 7 | Carry-forward balances entering the opening position (deferred revenue, demand wash-up, unspent capex, revaluation, appeal WACC) | WLG PSE5 (five of them) | §6, §7, §10 | Partly |
| 8 | Two-way demand wash-up with a threshold; one-way capex wash-up | AKL | §6, §7 | Check thresholds |
| 9 | No volume wash-up, airport bears forecast risk | BNE runway agreement, CHC | §6 | Switch off wash-up |
| 10 | Mid-period reopener triggered by capex change >5% or asset purchase | BNE, CHC (PLEXIT) | new | Not yet |
| 11 | Pre-funding charge that switches on at a trigger (runway land charge, M3R, expansion fee) | AKL RLC, MEL M3R, ADL expansion | §12 | Dev charges exist; trigger not |
| 12 | Price freeze then catch-up, or capped average with deferred revenue | AKL FY23, WLG PSE4, SYD | §10 | Price path with carried balance |
| 13 | Published discounts below the standard schedule | AKL 2025 | new | Not yet: discount layer |
| 14 | Incentives and rebates netted from revenue (growth, transfer, green aircraft) | WLG, DUD, HLZ | §5 | Check |
| 15 | Transfer/transit charged once or at a discount, with rules on which carrier pays | CHC, AKL, ADL, WLG | §13 | Not yet |
| 16 | MCTOW charges calibrated to per-passenger at an assumed load factor (70%, 80%, 90%) | WLG 80%, Whanganui 70%, AKL 90% default | §13 | Not yet |
| 17 | Weight bands: single band for whole aircraft vs incremental; heavy taper (>100 t at 10%); minimums | AKL, WLG, PN, BNE | §13 | Check |
| 18 | Peak movement charges and noise surcharges | WLG, BNE, SYD | §13 | Not yet |
| 19 | Government-mandated security as a separate reconciled pass-through, often departures only | ADL, MEL, BNE, TSV | new | Not yet |
| 20 | CPI cap on one customer category | SYD regional | new | Not yet: per-category constraint |
| 21 | Signatory vs non-signatory schedules | MEL, ADL | new | Scenario |
| 22 | Opex escalated by non-tradeable inflation, construction index for capex | AKL, WLG | §16 | Check index inputs |
| 23 | Owner-funded capex, charges recover opex only (subsidy share) | Whanganui, many councils | §5 | Not yet: recovery-share input |
| 24 | Demand capped by noise boundary, movement cap or curfew | ZQN, SYD | §16 | Forecast input only |
| 25 | Year end 31 March vs 30 June | WLG vs AKL/CHC | §16 | Check |
| 26 | Return on assets the ACCC way (EBITA / average tangible aero assets) | ACCC | new | New output |

## What I could not do, and what to check next

- **Document copies.** PDFs are linked from sources.md, not stored in the repo.
- **Not yet confirmed:** the final 2026 airport cost of capital IM amendment and the major-investment ID rules;
  final revised APPs; the Civil Aviation Act 2023 Part 7 section numbers; Sydney's movement cap and curfew detail;
  Queenstown's conditions of use; Western Sydney's charges; ACCC Appendix A (line-in-the-sand method).
- **Worth reading next:** ID pricing template (XLSX) to match the IRR to the cent; WIAL PSE5 Commission findings;
  PC regional airfares interim report; AKL PSE5 consultation (2027).
