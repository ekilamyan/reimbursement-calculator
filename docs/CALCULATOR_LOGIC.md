# Reimbursement Calculator: Logic & Handoff Guide

This document explains how the Reimbursement Calculator works, so the logic can be rebuilt in a different system. It covers:
- what the calculator answers;
- the inputs and outputs;
- the algorithm, step by step;
- the rules for edge cases;
- a full worked example;
- test cases to check a new implementation against.

The source code is the reference implementation. If this document and the code ever disagree, the code and its tests win:

| What | Where |
|---|---|
| Calculation engine (pure TypeScript, no framework) | `src/app/calculator/reimbursement-engine.ts` |
| Test cases (the 7 worked examples) | `src/app/calculator/examples.ts` |
| Unit tests (engine) | `src/app/calculator/reimbursement-engine.spec.ts` |
| UI (Angular + PrimeNG form and results table) | `src/app/calculator/reimbursement-calculator.ts / .html / .scss` |
| Preset values and the Level of Care list | `src/app/calculator/preset.ts` |
| Browser tests (Playwright) | `e2e/` |

The engine is the only part you need to port. It is one pure function of about 100 lines, `calculateReimbursement(input) → result`, with no dependencies. The UI is just a form that feeds it.

---

## 1. What the calculator answers

> *"For a patient admitted for N days at these levels of care, how much will the treatment facility receive from insurance each day, and in total?"*

Every billed day has a **rate** (the expected allowed amount for that level of care). Part of each day's rate is the **patient's responsibility**: first the deductible, then the patient's co-insurance share until the out-of-pocket maximum (OOP) is reached. The rest is paid by insurance to the facility. The calculator walks through each day in order and tracks how the deductible and OOP get used up.

## 2. Glossary

| Term | Meaning |
|---|---|
| **Rate** | The dollar amount billed per day for a level of care (e.g. DTX $300/day). |
| **LOC (Level of Care)** | The type of treatment, e.g. DTX (detox), RTC (residential), PHP, IOP. Each LOC row has a rate and a number of days. |
| **Deductible** | What the patient must pay in full before insurance pays anything. |
| **Deductible Met** | How much of the deductible the patient has already paid this benefit period. |
| **Max OOP** | The most the patient can pay in a benefit period. After this, the patient pays nothing more. |
| **Max OOP Met** | How much the patient has already paid toward the Max OOP. |
| **Unlimited OOP** | The plan has no OOP max. The patient keeps paying co-insurance forever. |
| **Co-insurance % to Provider / Patient** | After the deductible, how each dollar of the rate is split. Always adds up to 100% (e.g. 60/40). |
| **Payment After OOP is Met** | Once the OOP is reached, the % of the rate that insurance pays the facility. |
| **Deductible Included in OOP** | Yes means money paid toward the deductible also counts toward the OOP. No means they are separate buckets. |

## 3. Inputs

| Field | Type | Notes |
|---|---|---|
| `deductible` | money ≥ 0 | Required. |
| `deductibleMet` | money ≥ 0 | Defaults to 0. |
| `maxOop` | money ≥ 0 | Required unless `oopUnlimited`. |
| `maxOopMet` | money ≥ 0 | Defaults to 0. Ignored when `oopUnlimited`. |
| `oopUnlimited` | boolean | When true, the OOP can never be met. |
| `providerPct` | 0–100 | Co-insurance % to the provider (the facility). |
| `patientPct` | 0–100 | Co-insurance % to the patient. **`providerPct + patientPct` must = 100.** |
| `afterOopPct` | 0–100 | Payment After OOP is Met. Defaults to 100. |
| `deductibleIncludedInOop` | boolean | Defaults to No. |
| `levelsOfCare` | list of `{ name, rate, days }` | Processed **in the order given**. `rate` ≥ 0, `days` ≥ 1 (whole days). |

Order matters. The LOC rows are flattened into one timeline of days: all the days of row 1, then all the days of row 2, and so on. DTX × 5 followed by RTC × 6 gives a different result from RTC × 6 followed by DTX × 5.

## 4. Outputs

One row per day, plus totals.

| Field | Meaning |
|---|---|
| `day` | 1-based day number across all LOC rows. |
| `loc`, `rate` | The LOC name and rate for that day. |
| `payment` | **What the facility receives for this day.** This is the main number. |
| `patientResponsibility` | What the patient owes for this day (deductible + co-insurance applied to the OOP). |
| `remainingDeductible` | Deductible left **at the end of** the day. |
| `remainingOop` | OOP left at the end of the day, or `null` for Unlimited. See the display rule in §6.6. |
| `events` | `deductible-met` and/or `oop-met` when that threshold is reached on this day. The UI highlights these rows. |
| `totalPayment` | Sum of every day's `payment`. |
| `totalBilled` | Sum of every day's `rate`. |
| `totalPatientResponsibility` | Sum of every day's `patientResponsibility`. |

## 5. The algorithm

### 5.1 Starting balances

```
dedLeft = max(0, deductible − deductibleMet)

if oopUnlimited:
    oopLeft = ∞
else:
    oopRemaining = max(0, maxOop − maxOopMet)
    if deductibleIncludedInOop:
        dedLeft = min(dedLeft, oopRemaining)        // deductible can't exceed the OOP it's part of
        oopLeft = oopRemaining − dedLeft            // OOP left *after* the deductible is paid
    else:
        oopLeft = oopRemaining
```

`oopLeft` always means the co-insurance the patient still has to pay **after** the deductible. When the deductible is included in the OOP, the deductible still owed is taken out of the OOP up front. This assumes "Max OOP Met" already includes "Deductible Met", which is how payers report it.

### 5.2 Each day goes through up to three phases

A single day can pass through more than one phase. For example, it can finish the deductible and then start co-insurance on the same day.

```
for each day (in order):
    remaining = rate
    payment   = 0
    patient   = 0

    // Phase 1: DEDUCTIBLE. The patient pays 100% until the deductible is met.
    if dedLeft > 0:
        take      = min(remaining, dedLeft)
        dedLeft  -= take
        remaining -= take
        patient  += take
        if dedLeft == 0: mark "deductible-met"

    if remaining > 0:
        if oopLeft > 0:
            // Phase 2: CO-INSURANCE. Split what's left of the day.
            patientShare = remaining × patientPct

            if patientShare <= oopLeft:
                // Normal co-insurance day
                oopLeft -= patientShare
                patient += patientShare
                payment += remaining × providerPct
                if oopLeft == 0: mark "oop-met"
            else:
                // The OOP runs out partway through this day (see 5.3)
                overshoot = patientShare − oopLeft
                payment  += remaining × providerPct  +  overshoot × afterOopPct
                patient  += oopLeft
                oopLeft   = 0
                mark "oop-met"
        else:
            // Phase 3: AFTER OOP. The patient owes nothing more.
            payment += remaining × afterOopPct
```

The deductible phase pays the facility nothing, because the patient owes the whole amount.

### 5.3 The day the OOP is met

This is the one non-obvious rule. When the patient's co-insurance share for the day is larger than what is left of their OOP:

1. Split the remaining rate normally. The facility gets `providerPct` of it.
2. The patient pays only what is left of their OOP. The extra (`overshoot = patientShare − oopLeft`) is no longer the patient's to pay.
3. Insurance pays `afterOopPct` of that overshoot to the facility.

**Example:** a $300 day, 60/40 split, $100 of OOP left, 40% after OOP.
- Normal split: facility $180, patient $120.
- The patient only owes $100, so $20 is overshoot.
- Facility gets $180 + 40% × $20 = **$188**. The patient pays $100.

When `afterOopPct` is 100%, this works out to `remaining − oopLeft`. In other words, the facility gets everything the patient doesn't pay, which matches standard in-network claim adjudication.

> **Design decision:** an alternative "proportional" method was considered. It splits the day into a before-OOP part and an after-OOP part, and would pay $170 in the example above. **It was rejected.** Only the method above is implemented. Do not reintroduce the proportional split.

### 5.4 Totals

`totalPayment`, `totalBilled` and `totalPatientResponsibility` are plain sums of the per-day values. They are computed after each day has been rounded to the cent (see §6.1).

## 6. Rules and edge cases

### 6.1 Money and rounding
- **All math is done in integer cents.** Convert every dollar input with `round(dollars × 100)` and convert back only for display. This avoids floating-point drift: in plain floats, 0.1 × 0.7 × 3 = 0.21000000000000002.
- **Every percentage step rounds to the nearest cent** (half rounds up). Each multiplication by a % is rounded on its own, before being added to anything else:
  - `remaining × patientPct`
  - `remaining × providerPct`
  - `overshoot × afterOopPct`
  - `remaining × afterOopPct`
- Totals are sums of the already-rounded daily values.

### 6.2 Percentages
- Percentages are clamped to 0–100 by the engine.
- The UI enforces `providerPct + patientPct = 100`. Typing one auto-fills the other, and the form won't calculate otherwise. A port should enforce the same rule.

### 6.3 Patient co-insurance of 0%
`patientShare` is always 0, so the OOP is **never** met. Every day after the deductible pays `remaining × providerPct` (100%). The engine doesn't treat this as an error.

### 6.4 Already-met balances
- **Deductible already met** (`deductibleMet ≥ deductible`): co-insurance starts on day 1.
- **OOP already met** (`maxOopMet ≥ maxOop`): every day after the deductible pays at `afterOopPct`.
- **Met amounts above the limits:** they never produce negative balances (`max(0, …)`).

### 6.5 Deductible included in OOP
- `oopLeft = (maxOop − maxOopMet) − (deductible − deductibleMet)`, computed once up front.
- If the remaining deductible is larger than the remaining OOP, the deductible is **capped** at the remaining OOP. Example: deductible $1,000, OOP $600, included. The patient pays at most $600 in total, and once that's paid the days pay at `afterOopPct`.

### 6.6 How `remainingOop` is displayed
When the deductible is included in the OOP, the displayed `remainingOop` **adds back the deductible still owed**, so it reads as "total OOP still owed". This matches the original design's results screen. With deductible $500 included in an OOP of $1,000, after a $300 day 1 the display shows **$700**, not $500. When the deductible is not included, `remainingOop` is just the OOP bucket. It shows `null` / "Unlimited" when the OOP is unlimited.

### 6.7 Other
- **No LOC rows, or 0 days:** the result is empty with totals of 0.
- **Fractional days** are floored to whole days.

### 6.8 Out of scope (not modelled)
These do not exist in the calculator. Decide separately whether the new system needs them:
- copays;
- benefit-year / date boundaries;
- family vs. individual accumulators;
- visit or day limits;
- per-diem caps;
- out-of-network balance billing;
- authorization/denial logic;
- different co-insurance per LOC.

Every LOC uses the same deductible, OOP and percentages.

## 7. Full worked example (Example 7, the "Preset" values)

**Inputs:**
- Deductible $500, Deductible Met $0.
- Max OOP $1,000, Max OOP Met $0.
- Deductible **included** in OOP: Yes.
- Co-insurance 60% provider / 40% patient.
- Payment After OOP 60%.
- LOCs: DTX $300 × 5 days, then RTC $400 × 6 days.

**Starting balances:** `dedLeft = 500` and `oopLeft = 1000 − 500 = 500`.

| Day | LOC | Rate | What happens | Patient | **Facility** | Ded left | OOP left (displayed) |
|---|---|---|---|---|---|---|---|
| 1 | DTX | 300 | All $300 to the deductible | 300 | **0** | 200 | 700 |
| 2 | DTX | 300 | $200 finishes the deductible. The other $100 is split 60/40: patient $40, facility $60 | 240 | **60** | 0 | 460 |
| 3 | DTX | 300 | 60/40: patient $120, facility $180 | 120 | **180** | 0 | 340 |
| 4 | DTX | 300 | 60/40 | 120 | **180** | 0 | 220 |
| 5 | DTX | 300 | 60/40 | 120 | **180** | 0 | 100 |
| 6 | RTC | 400 | OOP met: patient share would be $160 but only $100 is left (overshoot $60). Facility gets 60% × 400 + 60% × 60 = 240 + 36 | 100 | **276** | 0 | 0 |
| 7–11 | RTC | 400 | After OOP: 60% × 400 | 0 | **240** each | 0 | 0 |

**Total to facility = $2,076.** The patient's total responsibility is $1,000, exactly the Max OOP, and the total billed is $3,900.

## 8. Test cases

All seven examples from the original design are encoded in `src/app/calculator/examples.ts`, with the expected payment for every day. **Port these as the acceptance tests of the new implementation.**

The columns below are: Ded (deductible), OOP (Max OOP), Incl.? (deductible included in OOP), Co-ins (provider/patient %), After (Payment After OOP %).

| # | Ded | OOP | Incl.? | Co-ins | After | LOCs | Daily facility payments | **Total** |
|---|---|---|---|---|---|---|---|---|
| 1 | 1000 | 500 | No | 0/100 | 100% | DTX 300×10 | 0,0,0,0,0,300,300,300,300,300 | **1,500** |
| 2 | 500 | 1000 | Yes | 0/100 | 100% | DTX 300×10 | 0,0,0,200,300,300,300,300,300,300 | **2,000** |
| 3 | 500 | 500 | No | 60/40 | 100% | DTX 300×10 | 0,60,180,180,180,200,300,300,300,300 | **2,000** |
| 4 | 500 | 1000 | Yes | 60/40 | 40% | DTX 300×10 | 0,60,180,180,180,188,120,120,120,120 | **1,268** |
| 5 | 500 | 500 | No | 60/40 | 40% | DTX 300×5, RTC 400×6 | 0,60,180,180,180,264,160,160,160,160,160 | **1,664** |
| 6 | 500 | Unlimited | — | 60/40 | 40% | DTX 300×5, RTC 400×6 | 0,60,180,180,180,240,240,240,240,240,240 | **2,040** |
| 7 | 500 | 1000 | Yes | 60/40 | 60% | DTX 300×5, RTC 400×6 | 0,60,180,180,180,276,240,240,240,240,240 | **2,076** |

Deductible Met and Max OOP Met are 0 in all seven examples.

Edge-case tests are in `reimbursement-engine.spec.ts` (Met amounts, the included-in-OOP formula, deductible 0, both thresholds met on the same day, patient 0%, deductible capping, cent rounding, no LOCs). A few that are easy to get wrong:

| Scenario | Expected |
|---|---|
| Ded 100, OOP 40 (not included), 60/40, after 100%, RTC 400 × 1 | Day 1 hits both `deductible-met` and `oop-met`. Payment = 180 + 100% × (120 − 40) = **260** |
| Ded 500 (200 met), OOP 1000 (200 met), included, 60/40, DTX 300 | Ded left 300 is met on day 1. OOP left = 800 − 300 = **500**, then 380 after day 2 |
| Ded 1000, OOP 600, included, 60/40, after 100%, DTX 300 | Ded capped at 600. Days 1–2 pay 0, day 3 onward pays **300** |
| Ded 0, Unlimited, 70/30, rate $0.10 × 3 days | Total **$0.21** exactly (cent math) |

## 9. Notes on the original source material

The calculator was rebuilt from a written explanation plus 7 hand-worked examples and screenshots. The hand math was correct, but the screenshots had typos. The test inputs above use the corrected values:
- **Examples 2 and 4:** the form shows OOP $500 with Included = No, but the math uses OOP $1,000 with Included = Yes. Both give the same results.
- **Figure 7:** the form shows 100% / No, but the results match 60% / Yes (Example 7 above).
- **RTC rows:** some are labelled $300 instead of $400 (Examples 5–6 and the Rate column of Figures 6–7).
- **"Deductible =" labels:** a few lines say "Deductible =" where they mean "OOP =" (Example 1 day 5, Example 2 day 4).

An older prototype (`working calculator.txt`) also exists. **Do not use it as a reference.** It has known bugs:
- the LOCs are hardcoded;
- it has no Met fields;
- it adds the provider's share to the patient balance;
- it ignores the after-OOP % on the day the OOP is met;
- it mishandles "included" (it just does `oop − deductible`).

## 10. Porting checklist

- [ ] Implement `calculateReimbursement` as a pure function with integer-cent math (§5, §6.1).
- [ ] Process LOC days in input order. Each day can pass through deductible, then co-insurance, then after-OOP.
- [ ] Use the OOP-met-day rule from §5.3 only.
- [ ] Apply the included-in-OOP formula and the capping rule (§6.5).
- [ ] Add back the deductible in the displayed remaining OOP when it is included (§6.6).
- [ ] Validate inputs: required fields, co-insurance adds up to 100, days ≥ 1, money ≥ 0.
- [ ] Port all 7 examples (every daily payment and the total) plus the edge cases as automated tests.
- [ ] Wire the inputs to real VOB data. In this repo, the "Preset" button fills from a hardcoded constant (`preset.ts`) that stands in for VOB benefits and facility LOC rates.

## 11. Running this reference app

```bash
npm install
npm start                      # http://localhost:4200
npm test                       # unit tests (Vitest)
npm run e2e                    # browser tests (Playwright; uses port 4300)
E2E_PORT=4310 npm run e2e      # if port 4300 is in use
```

Stack: Angular 21 (standalone components, signals, zoneless) and PrimeNG 21. PrimeNG is pinned to v21 because v22 requires Angular 22.
