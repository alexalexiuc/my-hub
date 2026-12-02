# Term deposits

| Status | implemented                                                                                 |
| ------ | ------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/utils/deposit.ts`, `packages/shared/src/services/finances/deposits.ts` |

## Why

A loan models money borrowed on a schedule, but nothing modelled money **placed** at a fixed rate for a fixed
term. A term deposit was a "tracking" account with no rate or maturity, so the system couldn't say how much
it would earn, what comes back after tax, when it matures, or when to act. The first real case was a
200,000 MDL deposit at 8% for 12 months with monthly payouts, held as several tranches at the bank.

## What it is

A `deposit` account type, the mirror of a loan: money goes in by transfer, earns a known rate for a known
term, pays (or capitalizes) interest, and comes back at maturity. The system forecasts the schedule and net
interest, warns before maturity and when a payout is overdue, and shows deposits in net worth and the
reports.

## Goals and non-goals

- **Goal:** know the expected net income and the maturity date, and be told in time to decide what to do
  next.
- **Goal:** warn when a deposit (with capitalized interest) would exceed the deposit-guarantee limit.
- **Non-goal:** posting anything automatically. The schedule is a forecast; interest, mode changes and
  closing are explicit transactions, as with loans.
- **Later:** state bonds, floating rates with history, auto-renew chains. **Out:** bank sync, and savings
  without a term (those stay bank accounts with a rate).

## Decisions

- **Funding and return are transfers,** never corrections or spending. Moving money into a deposit is
  saving, not an expense.
- **Interest is one net income row,** with gross, tax and net kept on it. A separate tax expense row would
  distort cashflow and budgets.
- **Several identical tranches are one account;** the count is informational.
- **Interest is recorded through its own tool,** not a plain transaction, because only that tool tags it so
  "interest received" adds up.
- **The "Interest" category is used if it exists, never auto-created.**
- **Changing the payout mode keeps history:** periods before the change keep the old mode, and only later
  ones are recomputed.
- **Available balance excludes deposits by default,** since the money is locked until maturity.

## Rules

| ID   | Rule                                                                                | Why                                                        |
| ---- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| R-01 | Deposit funding and return never count as spending.                                 | They are saving; spending reports would double-count.      |
| R-02 | Maturity alerts fire 14 days before, and once when a payout is 3 days overdue.      | Enough time to decide on renewal; one nudge, not a stream. |
| R-03 | Breaking early books the forfeited interest as an expense so the balance reaches 0. | A closed deposit must not leave a phantom balance.         |

## Scenarios

- **200,000 MDL, 8%, 12 months, monthly payout, 6% tax:** 16,000 gross, 960 tax, 15,040 net; about
  1,253.33 net a month.
- **Capitalized monthly, 185,000 MDL:** about 199,400 at maturity, within the guarantee. 200,000 MDL ends
  about 215,570 and crosses the limit at the first capitalization; the largest principal that stays within it
  is about 185,555.
