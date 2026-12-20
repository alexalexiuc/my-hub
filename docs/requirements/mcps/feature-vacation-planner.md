# Vacation planner

| Status | implemented                                                                                                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/utils/{vacation,holidays-md}.ts`, `packages/shared/src/services/vacation`, `packages/hub/src/app/vacation`, `vacation-domain` skill |

## Why

In Moldova, leave pay is not "same money, a day off". It is an average of the three months before the
leave, paid per calendar day, so a day off can pay more or less than working it. Weekends inside a leave cost
balance but are paid, and holidays inside it cost nothing. Which week to take off therefore changes both the
money and how much rest the balance buys, and nobody can work that out in their head. The planner shows it per
day, Booking-style, and Claude answers "what's the best time to take 7 days in May–July?".

## What it is

A month grid coloured by how each day changes net pay if taken as leave; pricing for any span (balance cost,
net pay, difference against working, total rest including adjacent weekends); ranked best leave windows; the
leave balance on any date. Leave and salaries are recorded in the Hub or through Claude. With no profile set
up, the Hub shows a labelled demo calendar.

## Goals and non-goals

- **Goal:** follow the law exactly, with a test against a published worked example.
- **Goal:** survive law changes without code changes. The rules are data: versioned rule sets by date,
  country and region, with drafts previewed on request.
- **Goal:** say when an answer rests on a guess (a carried-forward salary, a missing holiday year, a missing
  tax regime).
- **Non-goal:** payroll. It estimates the difference leave makes, not a payslip.

## Legal basis (verified 2026-09-27)

| Rule                                                                                                                                                                      | Source                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| At least 28 calendar days a year; non-working holidays inside a leave are not counted.                                                                                    | Labour Code art. 112          |
| Holidays: 1 Jan, 7–8 Jan, 8 Mar, Orthodox Easter Sun + Mon, Blajini, 1 May, 9 May, 1 Jun, 27 Aug, 31 Aug, 25 Dec, plus the local hram day. Not moved when on a weekend.   | Labour Code art. 111          |
| Pay is at least the average monthly salary; the HG 426 method below is how that is computed.                                                                              | Labour Code art. 117          |
| Average over the 3 calendar months before the leave month; per working day = earnings ÷ days worked; per calendar day = that × working days ÷ (calendar days − holidays). | HG 426/2004                   |
| Leave months stay in the window minus their leave days; no work in the window → latest 3 worked months within 12; a raise → only the period after it.                     | HG 426/2004                   |
| Standard payroll: 9% medical, 12% income tax after it (marginal net share 0.8008). IT Park: employer pays a single tax, no withholding.                                   | Fiscal Code 2026              |
| 2027 reform (draft): 22 working days instead of 28 calendar days; balances accrued before stay valid; pay formula not published.                                          | Ministry of Labour, June 2026 |

## Decisions

- **The law is data, not branches.** The 2027 reform and later changes are new rule-set rows. With no rule
  set for a date, the latest one already started continues (a law stays until replaced).
- **Balance is spent oldest bucket first:** pre-2027 calendar days before 2027 working days, each under its
  own unit and rate.
- **Rates are computed per request, not cached:** a rate needs about three salary rows plus that window's
  holidays, and a cache would go stale whenever a salary or leave changes.
- **Rule set for a leave is derived from its dates,** not stored, since stored ids go stale when rule sets
  change.
- **Taxes as linear marginal rates per regime.** The personal exemption is a fixed monthly amount, so it
  cancels out of a difference while taxable income stays positive.
- **Best windows take either leave days to spend or rest days wanted,** because "7 days" was ambiguous, and
  "use the least balance" only makes sense for a fixed rest length.
- **A month with no salary row** uses the latest projection, else the profile's base salary, else the last
  actual salary with a warning. Bonuses never carry forward.
- **Holidays for the next year are researched by Claude** (a scheduled claude.ai routine each December:
  Orthodox Easter, the hram day, Government day transfers) and written through setup. The worker can't call
  Claude.
- **One setup call validates everything before writing anything,** so a half-applied setup never exists.

## Rules

| ID   | Rule                                                                                     | Why                                                                              |
| ---- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| R-01 | A manually entered holiday is never overwritten by researched data.                      | The user knows their local hram day and employer transfers better than research. |
| R-02 | Every answer carries its data-quality warnings.                                          | A confident number from a guessed salary leads to a wrong leave decision.        |
| R-03 | Drafts take part only when a query asks for them.                                        | A draft law must not change real balances.                                       |
| R-04 | Searches cap at 366 days, spans at 60; dates at most 20 years after the opening balance. | Balance is simulated day by day; unbounded ranges are slow for no benefit.       |

## Scenarios

- **Published example (delucru.md):** 31,000 MDL over 3 months, 60 working days, 90 calendar days →
  31,000 / 60 × 60 / 90 = 344.44 per calendar day → 28 days = 9,644.44 MDL. Asserted in the engine tests.
