# Finance reports

| Status | implemented                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/finances/{reports,reporting}.ts`, `packages/hub/src/app/finances/reports` |

## Why

Day to day, the Finances pages answer "where am I this month". Twice a year questions are different: did the
month go to plan, how much did I actually save, did net worth grow, am I investing what I planned, how much
of the loan is gone. Those take several pages and some arithmetic to answer. A standing monthly and yearly
report answers them the same way every time, and arrives by email so the review happens without being
remembered.

## What it is

A **monthly report** (cashflow, budget progress, per-account flows, money saved, goal progress, loan
paydown, deposits, and a few insights) and a **yearly report** (net worth trajectory, yearly savings,
investing against the planned monthly contribution, loan payoff, category by month, year over year). Each is
a Hub page and an email (1st of the month, 5 January). Both are computed when read; nothing new is stored
except a monthly net worth snapshot.

## Goals and non-goals

- **Goal:** the same report from the same data, every time: no judgment, no LLM in the loop.
- **Goal:** flag bad data instead of hiding it. An account whose flows don't add up to its balance change is
  called out.
- **Non-goal:** a report MCP tool. Claude can already ask for cashflow, net worth history and comparisons, and
  judges what is notable better than fixed thresholds. Only the two missing building blocks (account flows,
  savings contributions) became tools.
- **Non-goal:** goal completion-date projections; the Goals page has those.

## Decisions

- **Compose existing reporting functions; no new tables.** The one gap found was that the net worth snapshot
  table had no writer, so net worth history was silently always empty. A monthly job now writes it, and runs
  before the report job.
- **"Saved" means net transfers into Goal, Tracking, Investment and Deposit accounts,** chosen by account type,
  never by account name or id, so it works for any budget.
- **Every savings figure carries both the account's currency and the budget currency.** A single converted
  number was labelled with the account's currency, and the original amount couldn't be recovered.
- **Investing against plan uses the Portfolio feature**, which already holds the planned monthly
  contribution and the actual buys, rather than a second target mechanism.
- **Loan paydown comes from the amortization schedule** for loans with interest (the single source of truth
  for loan balances), and from the ledger for interest-free loans, where every payment is principal.
- **Spike threshold ±40% against the trailing 3-month average,** fixed for now; revisit if noisy.

## Rules

| ID   | Rule                                                                             | Why                                                                           |
| ---- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| R-01 | Flows exclude balance corrections; balances include them.                        | So `reconciles: false` points exactly at a correction made inside the period. |
| R-02 | Report numbers come from the same functions as the Finances pages and MCP tools. | A report that disagrees with the page loses all trust.                        |
| R-03 | Default period is the last completed month or year.                              | A report on a period still running is misleading.                             |
