# Pricing mechanics: reference from the earlier engines

_Written 2026-12-10 from the earlier Python engine and the two airport models it was reconciled to. Reference only:
nothing here is a requirement until it is written as a SHALL line in a module's `spec.md` with a test._

**Purpose.** The earlier engines carry a number of odd, mechanical behaviours that matter to the price but are easy to
miss: when cash flows fall in the year, how a tilt is carried, how other revenue and past revenue are netted, and so
on. This document sets out what each one is for and how it works, so that threads building aeroprice can choose
deliberately whether and how to carry it over.

**Data rule.** No client figures or names appear here. The two airport models are called the **two-stage model**
(prices by till and aircraft category, one period structure for everything) and the **development-charge model**
(one unit per till, project levies with their own periods). Any number shown is an illustrative parameter or a public
regulatory default.

**Notation.** Per till/unit, year *t*: RAB°ₜ opening and RABᶜₜ closing Pricing-book value, *K* additions
(commissioned capex), *X* opex, *TD* tax depreciation (Tax book), *OI* other revenue, *L* locked (already earned)
revenue, *Q* volume, *I* price index (tilt), *P* price, *r* post-tax WACC, *T* tax rate. All flows positive; signs are
explicit in formulas.

Each mechanic has: **Purpose**, **Mechanics** (how it is calculated), **Options** seen in the earlier engines,
**Pitfalls**, and **aeroprice today** (from the specs on main at the time of writing).

---

## Contents

1. Cash-flow timing: mid-year, period-start resets and day counts
2. The NPV = 0 condition and closed-form price
3. Regulatory tax and the gross-up
4. Revaluation as income, and which assets are indexed
5. Other revenue (other income)
6. Locked years, past revenue and the implicit wash-up
7. Explicit capex timing wash-up
8. Price tilts within a period (fare index)
9. Tilting depreciation and the capital charge (asset level)
10. Whole-model price or revenue path with a carried balance
11. Residual (implied) RAB: levelising across periods
12. Development charges: own till, start year, asset-growth profile
13. Weighted units, category relativities and assembled charges
14. Allocation mechanics that move the price
15. Asset-engine conventions that move the price
16. Horizons, truncated periods and opex forecasting
17. Checks the engines ran
18. Summary table

---

## 1. Cash-flow timing: mid-year, period-start resets and day counts

**Purpose.** When in the year money moves decides how much return the airport earns on it. A half-year error on
revenue is worth roughly half a year's WACC on a year's revenue, which is about 1% on price.

**Mechanics (engine timing).**

- Each pricing period is valued at **its own start date**. Discount factors reset to 1 at the first year of every
  period and chain year by year inside it, using that year's WACC (so the WACC can vary by year):

  ```
  DFs_t = 1                     if t is the first year of its period
        = DFe_{t-1}             otherwise
  DFm_t = DFs_t / (1 + r_t)^0.5     mid-year
  DFe_t = DFs_t / (1 + r_t)         end of year
  ```

- **Opening RAB at start of year (DFs), closing RAB at end of year (DFe). Revenue, opex, capex, tax and other revenue
  at mid-year (DFm).** The `^0.5` is the mid-year convention, not an approximation.
- Consequence: capex commissioned in a year earns half a year's return through timing alone (spent mid-year, in the
  closing RAB at year end).

**Mechanics (regulatory template timing, by days).** The Commerce Commission's information-disclosure pricing template
does not use mid-year. Its default assumes **revenue arrives 148 days before year end and expenditure 182 days before
year end**, the opening investment on the first day of the period and the closing investment on the last day, and it
computes the IRR as Excel `XIRR` (time = actual days elapsed / 365, so leap years count).

```
first_day      = day after the previous financial year end
flow date      = year_end(fy) − 148 days (revenue) or − 182 days (expenditure)
t (years)      = (flow date − first_day).days / 365
IRR            = rate where Σ amount / (1 + rate)^t = 0
```

The earlier engine reported the IRR on four bases side by side:

| Basis | What it means |
| --- | --- |
| Engine basis | Mid-year flows, RAB at year ends, change in allocation shares treated as cash at start of year. Always = WACC. |
| Template flows, mid-year | Template cash lines (no cash for allocation-share changes), still mid-year. = WACC. |
| Template dates, revenue 182 days | Revenue and expenditure both 182 days before year end. ≈ WACC. |
| Template dates, revenue 148 days (default) | The template's default. About 0.15 points **below** the WACC, because revenue arrives later than the engine assumes. |

It also solved the **uplift**: the revenue scaling (tax following) that brings the 148-day IRR back to the WACC
(about +1% on price). The planned fix was a **revenue timing switch** in the engine (mid-year or the 148-day default),
compared side by side.

**Options.** Mid-year (default); end-year; template days (148/182); explicit days per flow type.

**Pitfalls.**

- Pricing on mid-year and disclosing on template dates shows an IRR shortfall that is purely timing. Either price on
  the days you will disclose on, or disclose the airport's own timing assumption.
- `XIRR` uses days/365 regardless of leap years; a day-count engine must do the same to match the template to the
  cent.
- The template's own "NPV check" is the NPV at its own IRR, so it always passes. The real test is IRR vs WACC.

**aeroprice today.** `cashFlowTiming` is "mid-year" or "end-year" (CALC-PER-001/002), discount years from the
period start, or "days" (CALC-PER-003, CALC-PRC-007): template dates and cash-flow form, XIRR = WACC.

---

## 2. The NPV = 0 condition and closed-form price

**Purpose.** Set prices so investors get exactly the WACC on the regulated asset base over each pricing period.

**Mechanics.** For one till/unit and one period *p*:

```
NPV_p = − RAB°_first·1 + Σ_{t∈p} FCF_t·DFm_t + RABᶜ_last·DFe_last = 0
FCF_t = Rev_t + OI_t − X_t − Tax_t − K_t
```

The engines write it year by year so that each year's RAB terms are discounted separately:

```
A_t (after tax)  = RAB°_t·DFs_t − RABᶜ_t·DFe_t + K_t·DFm_t + (1−T)·X_t·DFm_t − T·TD_t·DFm_t − (1−T)·OI_t·DFm_t
B_t (pre-tax)    = A_t / (1−T) − L_t·DFm_t
U_t              = Q_t · DFm_t · I_t                       (0 in locked years)
P_t              = I_t · Σ_{τ∈p} B_τ / Σ_{τ∈p} U_τ
```

In words: PV of pre-tax required revenue ÷ PV of tilt-weighted volume = first-year price; later years scale by the
tilt. No solver: exact because tax is linear in revenue and volume does not depend on price.

**Why year-by-year RAB terms (telescoping).** Inside a period DFs_t = DFe_{t−1}, so Σ(RAB°·DFs − RABᶜ·DFe) collapses
to RAB°_first − RABᶜ_last·DFe_last **plus** Σ(RAB°_t − RABᶜ_{t−1})·DFs_t. That last term is zero if the RAB rolls
forward cleanly, but it is **not** zero at unit level when allocation shares change between years: a unit's
opening RAB (this year's shares) differs from its closing RAB last year (last year's shares). The difference is a
transfer of capital between units at DFs; it nets to zero across units. Discounting every year captures it.

Three consequences:

1. **Inside a period, the depreciation profile does not affect price.** Only the RAB at the period's ends matters.
2. **Any roll-forward break** (opening(t+1) ≠ closing(t)) adds or removes value equal to break × DFs. Roll-forward
   integrity is a pricing input.
3. In the regulatory schedules, the allocation-share transfer appears as an "adjustment from cost allocation"
   (opening RAB less last year's closing RAB).

**Equivalence with building blocks (one-year period).** With regulatory depreciation RD and revaluation RV:

```
R·(1−T) = (r·RAB° + RD − RV)/(1+r)^0.5 + K·(1 − (1+r)^−0.5) + (1−T)·X − T·TD − (1−T)·OI
```

**aeroprice today.** CALC-BB-001 uses the sum-of-blocks form (return on opening + depreciation − revaluation + opex +
tax), and CALC-PRC-002 sets PV revenue = PV requirement. That matches the NPV form only if the timing of the return,
in-year capex and the period-end RAB is handled the same way; worth an explicit equivalence test against the NPV
form above, including a year where allocation shares change.

---

## 3. Regulatory tax and the gross-up

**Purpose.** Tax is a cost the airport recovers, but on a notional, unlevered basis consistent with a post-tax WACC.

**Mechanics.**

```
Tax_t = T · (Rev_t + OI_t − X_t − TD_t)        no interest deduction; TD from the Tax book
```

- Post-tax WACC already holds the debt tax shield, so deducting interest too would count it twice.
- **Revaluation is not taxed**; regulatory depreciation never enters tax.
- Gross-up: after-tax requirement / (1 − T) = pre-tax revenue.
- Tax book is separate: existing assets on diminishing value at rates implied by the last actuals; buildings at 0%
  from the year tax depreciation on buildings was removed; new capex on tax rates by asset type **and vintage**.

**Pitfalls.** Both earlier models hard-coded 28% in dozens of formulas: make the rate a parameter. Tax losses carried
forward, minimum tax or price elasticity would break the closed form and need an iterative solve.

---

## 4. Revaluation as income, and which assets are indexed

**Purpose.** Under an indexed RAB, the airport's return comes partly as revaluation gains, so revaluation must be
deducted from the revenue requirement.

**Mechanics.**

- Closing RAB includes revaluation; opening + additions − depreciation does not. So every dollar of revaluation cuts
  the after-tax requirement by a dollar in PV (1/(1−T) of pre-tax revenue). Untaxed.
- Revaluation rate by **asset type × year**, plus an **applies flag by allocation (or till) × year**. One model
  revalued only land at a fixed rate; the other revalued most asset types at CPI-like rates **but switched it off
  for development-charge tills**, so those run on an unindexed (historic-cost) RAB.
- Cumulative index C(b) = Π_{f<b}(1 + rate_f·flag_f); an asset with base year b₀ valued in year t is indexed by
  C(t)/C(b₀). Pricing book only.

**Pitfalls.**

- The index in one model stopped at the last year with a non-zero rate, so later years silently fell back to an index
  of 1 and assets lost their indexation. Extend the index across the full horizon.
- Revaluation interacting with a closed-form (non-recursive) depreciation projection breaks the roll-forward
  (section 15).

**aeroprice today.** CALC-AST-003: classes marked Revalued revalue by CPI × opening value. CALC-AST-007 switches it
on or off by pool, version and year (`Revalue: <pool>` parameters); CALC-AST-008 makes a CPI gap in any model year an
error.

---

## 5. Other revenue (other income)

**Purpose.** Some regulated revenue is not from the priced charges: airline leases and agency rental in the aero
terminal, aero revenue from GA or non-scheduled flights, and similar. Under a dual till it belongs to the aero till,
so it reduces what the charges must recover.

**Mechanics.**

- Input: lines (e.g. lease, rental, GA aero revenue) × till or allocator × year. Allocated to tills/units through the
  **same allocation** as costs.
- Deducted **after tax** in the requirement: `− (1−T)·OI_t·DFm_t` in A. Grossed up by 1/(1−T), this is the same as
  deducting OI pre-tax from required revenue: `B_t = … − OI_t·DFm_t`. The earlier engine's till-level code did it in
  the second form.
- It is taxed (it appears in the tax base) and included in confirmation revenue: Revenue = P·Q + L + OI.

**Options seen.** One model deducted it; the other did not include it in the pricing equation at all, although its
own notes said other income "must be taken off the final price". GA revenue was handled either as other income (no
GA price) or as a priced per-movement unit.

**Regulatory link.** The disclosure template separates the whole aero till (Schedule 18, includes non-charge revenue
and unpriced assets) from the pricing asset base (Schedule 19, charges only). Other revenue is what makes S18 differ
from S19; the earlier engine had no other revenue in its main model, so S18 = S19 there, and the split was on its
to-do list.

**Pitfalls.** Do not net other revenue off a till that also prices that revenue as a charge. Decide explicitly, per
line, whether it is "other revenue" or a priced unit.

**aeroprice today.** `other_revenue` dataset, allocated like costs and netted off the requirement before tax
(CALC-BB-002).

---

## 6. Locked years, past revenue and the implicit wash-up

**Purpose.** Re-solve a long pricing period part-way through (e.g. a development charge set years ago) so that the
**whole period**, including years already charged, has NPV = 0. Over- or under-recovery in past years is carried
forward at the WACC automatically.

**Mechanics.**

- A "past prices" flag by year marks years whose price is already set. In those years:
  - units are set to **zero**, so they carry no weight in the price solve;
  - their revenue is included as known revenue *L* and subtracted from B: `B_t = A_t/(1−T) − L_t·DFm_t`;
  - for historical years (up to the base year) *L* is **actual revenue**; for set-but-future years it is **set price ×
    current volume forecast**;
  - the published price in those years is the set price, not the solved one.
- Discounting runs from the **period start**, which can be years in the past, using historical WACCs for past years.
- So the remaining years' price is whatever makes the whole period NPV = 0: an implicit wash-up.

**Pitfalls found.** Past revenue was labelled "after tax" but used (correctly) as before-tax revenue; one year's
past price existed in the input table but was blank where the model read it, so that year's revenue counted as nil
(changing a levy by about 15%). The "already priced" test for some tills read a neighbouring till's row. Keep one
explicit locked-years input per till/unit and test it.

**aeroprice today.** Not modelled.

---

## 7. Explicit capex timing wash-up

**Purpose.** When major projects are commissioned at a different time from what was priced, the airport over- or
under-recovers. A wash-up returns or recovers the difference in the next period.

**Mechanics (as one airport's published policy was implemented).**

1. Exclude sustaining capital and any project under a materiality threshold (e.g. $1m commissioned).
2. A move of at least one year from the priced commissioning year qualifies (the threshold is a setting).
3. **Two-way**: later commissioning refunds the over-recovery; earlier recovers the shortfall.
4. **Timing only**: each project keeps its priced cost; only its year moves. Volumes and opex are not washed up.
5. Re-run the model with qualifying projects moved (all together, and one at a time to attribute by project). Prices
   for the period are set on that period's building blocks, so the difference in each year's revenue is what the
   airport would have been allowed.
6. Carry each year's difference to the **start of the next period** at WACC, from mid-year:

   ```
   diff_fy   = priced revenue_fy − washed-up revenue_fy     (positive: over-recovered, refund)
   factor_fy = (1 + r_fy)^0.5 · Π_{y = fy+1}^{next start − 1} (1 + r_y)
   washup    = Σ_fy diff_fy · factor_fy                     takes effect from the next period's start
   ```

**Options.** Threshold, minimum move, which project groups are excluded, "main commissioning year" of a multi-year
project (amount-weighted average year, rounded).

**aeroprice today.** Versions with inheritance (e.g. Base > Board > Washup, moving a project a year) cover the input
side. The carry-forward calculation and attribution by project are not built.

---

## 8. Price tilts within a period (fare index)

**Purpose.** Set the *shape* of prices inside a period (e.g. +2% a year, CPI, or flat) while the level is solved.

**Mechanics.** `I_t = 1` in the period's first year, `I_t = I_{t−1}·(1 + g_t)` after; `P_t = I_t · level`. The index
**resets at each period start**. g can be:

- one fare increase for every unit (two-stage model), or **per till** (development-charge model);
- a fixed % (e.g. 2%, or 2.5% to a year then flat), CPI, or a hand-set profile of steps that phase a charge in.

**Pitfalls.** One model read the fare increase from the first row of an unfiltered pivot (fragile). Tilts only shape
prices within a period; they do not smooth the step between periods (that is sections 9–11).

**aeroprice today.** CALC-PRC-003: `priceEscalation` "CPI" or "Flat", one setting for all charges.

---

## 9. Tilting depreciation and the capital charge (asset level)

**Purpose.** Spread the recovery of an asset differently over its life (less early, more late) so prices do not
jump when a big asset is commissioned. The earlier engine offered four **asset charge profiles** (Pricing book only;
Tax and Accounting books are never tilted):

| Profile | Setting | What it does |
| --- | --- | --- |
| Straight | N | Straight line over the (remaining) life. Default. |
| Tilted | Y | **Depreciation-only** tilt: depreciation grows by g a year. Does not target the capital charge or price. |
| Level | L | Level annuity: depreciation + return is the same every year of the asset's life. |
| Indexed | I | Indexed annuity: the charge grows by a fixed trend, CPI, or CPI × the asset's own volume growth. |

**Tilted depreciation (Y).** Each year, for each Pricing-book line on a life:

```
V = opening book + additions/2 + revaluation          value to depreciate
m = remaining life at the start of the year (years)
S = ((1+g)^m − 1) / g                                   (= m when g = 0)
Depreciation = V / S
```

Remaining life starts at a new line's life, or an existing line's book/gross × life; it falls by one a year, or by
half a year in the commissioning year (half-year rule). With g = 0 it reproduces straight line to 1e-8. Caveat seen:
the RAB stays higher for longer, so the **return** can fall faster than depreciation rises and prices can still fall
over time; and depreciation tilted past the asset-register horizon is never recovered inside the model.

**Level (L) and indexed (I) charge.** An annuity: at the WACC, the life's charges are worth exactly the asset's value.

```
V = opening book value       m = remaining life     r = WACC that year     g = index (0 for level)
F = (1+r)^−0.5 + (1+g)(1+r)^−1.5 + …   over m years        (PV of $1/yr mid-year, growing at g)
Charge        = V / F
Closing value = V·(1+r) − Charge·(1+r)^0.5
Depreciation  = opening + additions + revaluation − closing
```

- Equivalent to the Commission's tilted annuity with mid-year timing: `TA_t = C·(r−α)·(1+α)^(t−1) / (1 − ((1+α)/(1+r))^T)`;
  the end-year-equivalent charge = mid-year charge × √(1+r). The discounted-sum form also handles r = α.
- Commissioning and final half years are pro-rated (half a charge in the commissioning year).
- Re-worked each year from the value left, so a WACC change re-cuts the charge over the remaining life.
- Revaluation is offset in depreciation so the chosen charge holds.
- Depreciation can be **negative** early with an index (the value rises before it falls).

Options:

| Setting | Values | Meaning |
| --- | --- | --- |
| charge_assets | new, all | New capex only, or existing assets too over remaining life. |
| charge_index | fixed, cpi, cpi_units | Grow by a fixed trend, by CPI year by year, or by CPI × growth in the pricing units that pay for the asset (its allocator's driver), so its price per unit is flat in real terms. Units after the last priced year continue at the last year's growth. |
| charge_recut | wacc, never | Re-cut when WACC changes, or fix in year one and write off the remainder in the last year. |
| charge_from_fy | blank or a year | First year of the charge; before it, straight line. Blank rewrites existing assets' earlier years. |

The engine showed the effect as **"carried forward from straight line"** = RAB under the profile − RAB under straight
line, and a group of charts pricing the same run under every profile side by side.

**Why asset-level tilting is the hard route.** A per-asset tilt levelises one asset's charge, but a portfolio of
vintages, opex, tax and uneven volume growth all sit outside it, so it still does not give a constant price per
passenger. Section 11 is the exact method at till level. Use asset-level profiles for presentation or policy reasons
(e.g. recover a new terminal level in real terms), not to get a flat price.

**aeroprice today.** Straight, Tilted, Level and Indexed (fixed or CPI) profiles per version through `Asset profile`
parameters, with "carried forward from straight line" (CALC-AST-009 to 012). CPI x units is not built yet.

---

## 10. Whole-model price or revenue path with a carried balance

**Purpose.** Charge an agreed path (e.g. flat real price) rather than the stepped model price, without losing value:
the difference goes to a balance that earns the WACC until recovered.

**Mechanics.** For each till and unit:

```
Difference_t      = (model price_t − path price_t) × units_t          mid-year
Closing balance_t = opening balance_t × (1 + r_t) + Difference_t × (1 + r_t)^0.5
```

Positive = owed to the airport, negative = owed to airlines. The RAB and asset register do not change; the balance
sits beside them, **before tax**, carried at the post-tax WACC.

Path targets: `model`, `price_nominal`, `price_real`, `revenue_nominal`, `revenue_real`, `custom` (growth %). The
starting price/revenue is solved so the path's discounted revenue equals the model's over the chosen horizon (start
and end years; blank = first and last priced years), with varying WACC and volumes, so the balance closes at **zero at
the horizon** rather than at each period reset. Real paths compound CPI from an index of 1 in the first path year.
Price targets let revenue move with volume; revenue targets set price = revenue / volume (a non-zero revenue target
with zero volume is an error). A single agreed price can be typed for one till/unit/year; untyped years use the model
price and the balance simply carries. Each allocated till and unit is solved separately.

**Disclosure.** In the regulatory schedules the balance is the **carry-forward adjustment**: sign flipped (the template
subtracts it from the RAB) and **after tax**, balance × (1 − T), because recovering it later is taxed. Using the
pre-tax balance overstated the IRR (by about 0.15 points in a test run).

**aeroprice today.** Not built (STATUS step 5/6).

---

## 11. Residual (implied) RAB: levelising across periods

**Purpose.** The exact way to get a constant (nominal or real) price across many periods while keeping the asset
register straight line. Equivalent to section 10, but with the deferral inside the RAB.

**Mechanics.**

1. Solve **one long period** across the whole horizon, with today's opening RAB and the straight-line RAB at the
   horizon end; choose g (0, CPI or a profile). The normal engine returns the path.
2. Roll the RAB forward with the revenue that path produces:

   ```
   RAB*°_first = actual opening RAB
   RAB*ᶜ_t     = RAB*°_t·(1 + r_t) − FCF_t·(1 + r_t)^0.5        FCF with Rev = P·Q
   RAB*°_{t+1} = RAB*ᶜ_t
   RD*_t       = RAB*°_t + K_t + RV_t − RAB*ᶜ_t                  implied ("tilted") depreciation
   ```

3. Use RAB* at the boundaries of the normal periods: the normal engine then reproduces the long path exactly, and
   RAB*(horizon) = straight-line RAB(horizon).

**Equivalence to "price path + roll the delta forward".** With deferral D = RAB* − RAB^SL:

```
D_{t+1} = D_t·(1 + r_t) + (RR^SL_t − Rev_t)·(1 − T)·(1 + r_t)^0.5
```

Identical, provided the balance **compounds at the post-tax WACC**, the delta added to the RAB is the **after-tax**
shortfall (adding the pre-tax shortfall over-recovers by 1/(1−T)), the balance is recovered by the horizon, and tax
depreciation stays on its own schedule. A pre-tax revenue balance held outside the RAB (section 10) is also correct.

**Caveats.** Implied depreciation can be negative early (stakeholders may want a cap); the answer depends on
long-range forecasts and re-levelises at each reset; the path is flat only within the horizon; presentation (tilted RAB
vs straight-line RAB + deferral) is a disclosure choice, the maths is the same.

**Checks to run.** RAB*(horizon) = RAB^SL(horizon); short-period engine fed RAB* reproduces the long path; RAB^SL +
after-tax deferral compounded = RAB* every year; NPV = 0 in every period.

---

## 12. Development charges: own till, start year, asset-growth profile

**Purpose.** Recover a specific project (a terminal expansion, baggage system, reseal, lighting, water) through its own
per-passenger levy with its own RAB, period and path, often over a long period that started before the current
decision.

**Mechanics (as built in the development-charge model).**

- Each project is a **till** with its own allocator, so its assets, capex and tax depreciation land only there. Its
  RAB is usually **not revalued** (section 4).
- Long periods (10–20 years), discounted from the period start, with locked past years (section 6).
- A **first charge year** per till (an input). Before it the profile is 0; in it, 1.
- Profile after the start year: `I_t = I_{t−1} × (gross asset value_t / gross asset value_{t−1}) × (1 + inflation_t)`.
  The levy **steps up whenever capex lands in that till** and **never resets** at a new period.
- `hold_on_zero`: if the previous year's gross value is zero, hold the ratio at 1 instead of stopping.
- Charged per passenger (one levy charged per jet passenger only).

**Pitfalls found.** First charge years were hand-typed cells, not inputs; moving three of them reproduced a published
final decision to the cent, so they matter. Opex and discount-factor rows for later development tills pointed two rows
down (harmless while those tills had no opex). Make start year and profile rule explicit inputs per till.

**aeroprice today.** A charge can have its own periods, first charge year and an asset-growth profile with hold on
zero (CALC-PRC-008/009), on gross asset value from the asset roll (CALC-AST-013). Locked past years are not built.

---

## 13. Weighted units, category relativities and assembled charges

**Purpose.** Set prices for different aircraft or passenger categories in a fixed relationship, or build a published
per-passenger charge from several till prices.

**Mechanics.**

- **Fixed weight (development-charge model).** A weighted unit counts a jet passenger as *w* turboprop passengers
  (`Weighted = DT + w·(DJ + IN)`). Solve one price per weighted unit, then `price(category) = weighted price × weight`.
- **Allocation-driven relativity (two-stage model).** No weight: each till's costs are split to categories by drivers
  (passengers, landings × MTOW, floorplate), and each category is priced on its own costs and volume.
- **Assembled charges.** A published per-passenger charge is the sum of till prices for that category, e.g.
  airfield + terminal (+ each per-pax levy; jets also pay a jet-only levy). GA can be per movement.
- **Unpriced sink till.** The non-aero (dual-till) till exists so every dollar lands somewhere; it was "priced" on
  dummy fixed units (1,000 or 1,000,000). Ignore those prices and exclude the till from outputs.
- The two-stage model labelled one unit "MCTOW × landings" but actually used movements. Label units by what is used.

**aeroprice today.** Charges by Basis with filters (CALC-CHG-001), each recovering a Share of an end point. Fixed
weights: charges with a `Weight` on one end point share one weighted-unit price (CALC-PRC-010). Assembled charges:
the `published_charges` dataset and result (CALC-PUB-001). An end point no charge recovers stays unpriced and out of
prices (CALC-PRC-011). Allocation-driven relativity needs no extra feature: allocate to category end points.

---

## 14. Allocation mechanics that move the price

- **Two-stage vs one-stage.** Allocator → till (share s), then till's driver → unit (share w); combined a = s × w.
  One-stage maps allocator straight to (till, unit). aeroprice's route-based allocation to any depth covers both.
- **Shares that change every year** create inter-unit RAB transfers (section 2). Keep year-by-year RAB discounting.
- **Unit shares from drivers**: passenger shares, landings × MTOW shares, worked out from the selected volume scenario
  each year. One published model priced on new passengers but allocated costs on **stale** unit shares from an old
  forecast; support both "shares typed" and "shares from units".
- **Floorplate shares** = each category's dedicated area + shared areas split by the passengers of the categories
  sharing them, over total area. Variant "grown by passengers": hold the commercial share, start each aero category
  from its base-year share and grow it with its own passengers.
- **Corporate allocator** in proportion to directly attributable costs; **labour** by FTE; **revenue** allocator by
  till shares of statutory revenue.
- **Completeness.** Neither spreadsheet checked Σ allocated = Σ source; an allocator missing from the table made the
  amount vanish silently. The later engine added that check and dropped unused allocators. aeroprice: a pool with no
  allocator rows keeps its cost (CALC-ALLOC-004), which avoids the silent loss.
- **Relabelled allocators.** Some opex allocators were allocated as others (kept with the original label beside it).

---

## 15. Asset-engine conventions that move the price

- **First-year depreciation**: half a year in the commissioning year (one model, after an adviser's review) vs a full
  year (the other, inconsistent with mid-year capex). For diminishing value, half-year is `rate·A/2` then DV, not
  `1 − (1−rate)^0.5`. aeroprice: capex depreciates from the year after commissioning (CALC-AST-002), which is a third
  convention; the `firstYearDepreciation` setting now offers all three (CALC-AST-005), and CALC-AST-006 checks
  continuity.
- **Vintage-specific rules**: depreciation rule joined on (asset type, book, commissioning year), so lives can change
  for new vintages without touching existing assets.
- **Commissioning, not spend**: capex enters when commissioned (by half-year in one model); WIP enters on
  commissioning.
- **Recursive roll-forward**: one model computed every year in closed form from the base, which breaks
  opening(t+1) = closing(t) when revaluation and depreciation interact (a few $k a year), and that feeds the price.
  Roll forward recursively.
- **Pricing-book seed**: the RAB is not the accounting book. It is fixed at a base date (NBV as both gross and net
  with remaining lives, or cost and NBV with standard lives) and rolled forward with modelled, not actual,
  depreciation.
- **Fully-depreciated cap**: depreciation capped at opening + additions; compare like with like (revalued vs
  unrevalued) when filtering spent lines.
- Quirks kept for reconciliation only (switch `replicate_rpp`): revaluation of additions breaking after year one,
  negative additions dropped, an unrecognised method code giving no accounting depreciation.

---

## 16. Horizons, truncated periods and opex forecasting

- **Asset horizon < pricing horizon.** One model projected assets to a year four years before its last priced year,
  so the RAB was zero afterwards and later prices recovered only opex. Project the register at least to the last
  priced year (the engine defaulted to the model end).
- **Truncated last period.** Prices stopped part-way through a period, so that period was priced on its first years
  only (`pricing_last_fy`). Warn when a period runs past the priced horizon.
- **Opex after the input years**: per allocator, from a set year, a blank year uses `pax_cpi` (prior × (1 + pax
  growth) × (1 + CPI), the default), `cpi`, `flat`, or `manual` (zero until supplied). One model hid this assumption in
  its calculation sheet; make it an input.
- **CPI after the CPI file ends**: hold the last rate (default) rather than drop to 0.
- **Opex stops before periods end** in one model, so a late period had a year with no opex.
- **Terminal value at the horizon**: straight-line RAB, residual RAB, or zero if the horizon covers every life.
  Decide explicitly.

**aeroprice today.** Opex forecast per pool by pax_cpi (default), cpi, flat or manual from a set year
(CALC-OPX-001/002); CPI holds its last rate (CALC-PAR-002); truncated periods and asset or opex horizons short of the
last priced year are run-report warnings (CALC-PER-004, CALC-HOR-001). Terminal value is not built.

---

## 17. Checks the engines ran

- NPV = 0 for every till/unit/period (confirmation: revenue, EBIT, tax, FCF, NPV).
- Re-pricing: Σ P·Q·DFm + Σ L·DFm = Σ A/(1−T) per period; residual "gap" per period ≈ 0.
- Roll-forward continuity per line, book and allocation (and at unit level when shares are constant).
- Σ allocated = Σ source for RAB°, RABᶜ, K, TD, X, OI each year; shares sum to 1.
- Every allocator, method code and asset type used exists in the rule tables.
- Asset horizon ≥ pricing horizon; revaluation index covers the horizon.
- IRR vs WACC on the four timing bases (section 1).
- Scenario regression: every scenario changes price or revenue unless its data equals the default.

---

## 18. Summary table

| # | Mechanic | Earlier engines | aeroprice today |
| --- | --- | --- | --- |
| 1 | Day-count (148/182 days) timing and XIRR | IRR reported on four bases; engine switch planned | Mid-year, end-year or days (148/182) |
| 1 | Discount reset at each period start, WACC by year | Yes | Discount years from period start |
| 2 | NPV form with year-by-year RAB (allocation transfers) | Yes | Sum-of-blocks form; equivalence untested |
| 3 | Unlevered regulatory tax, tax book, rate as parameter | Yes (rate hard-coded in the spreadsheets) | Tax in CALC-BB-001 |
| 4 | Revaluation on/off by till or allocator | One model | Class flag only |
| 5 | Other revenue netted after tax | One model | Yes, before tax (same result) |
| 6 | Locked past years, implicit wash-up | One model | No |
| 7 | Capex timing wash-up carried to next period | One model | Versions only |
| 8 | Tilt per till, hand-set profiles | One model per till; other global | Global CPI or Flat |
| 9 | Tilted / level / indexed asset charge | Yes, four profiles | Straight line |
| 10 | Price/revenue path with carried balance | Yes | No |
| 11 | Residual RAB levelisation | Described, tested on an example | No |
| 12 | Development-charge tills, start year, asset-growth profile | One model | Yes (no locked years) |
| 13 | Fixed category weights, assembled charges | One model | Shares only |
| 14 | Allocation completeness, shares from units | Later engine | Pool keeps cost; routes |
| 15 | Half-year first-year depreciation, recursive roll | Mixed | Next-year start |
| 16 | Opex forecast methods, horizon checks | Yes | Not yet |
