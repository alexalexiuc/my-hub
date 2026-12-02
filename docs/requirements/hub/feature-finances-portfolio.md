# ETF portfolio

| Status | implemented                                                                                                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/finances/{portfolio,tickerPrices,portfolio-notes}.ts`, `packages/shared/src/utils/{portfolio,drawdown}.ts`, `packages/hub/src/app/finances/portfolio` |

## Why

The user invests a planned amount every month (DCA) into a few Xetra-listed UCITS ETFs (e.g. SPYL, EXUS,
SXRV) at a broker, and tracked it in a spreadsheet. The questions that matter between buys are not "what is
it worth": am I keeping to the plan, is today a dip worth buying early, how far off the target allocation am
I, and what did I decide last time and why. The broker's app doesn't answer those, and the spreadsheet needed
manual price updates.

## What it is

Positions with target allocations; monthly **supply events** (date, cash put in, a buy line per ETF); prices
fetched daily. From those: value, profit with and without fees, actual vs target allocation, value history,
growth projections, a **contribution cadence** (ahead / on track / behind, and when the next buy is due), a
**dip gauge** (how far the basket is below its recent peak), and a **notes journal** of decisions. Claude
reads all of it through the Finances MCP, so "should I buy now?" is answered with the cadence, the dip and
past notes.

## Goals and non-goals

- **Goal:** answer "am I on plan, and is now a good time to buy?" at a glance or in chat.
- **Goal:** keep the reasoning behind past decisions next to the numbers.
- **Non-goal:** part of net worth or the accounts ledger. The portfolio is standalone. (why: unknown — the
  broker cash isn't an account here, or deliberate separation?)
- **Non-goal:** a broker integration. Buys are recorded by hand or through Claude.

## Decisions

- **Cadence is a savings-plan accrual.** One planned contribution accrues per month from a start month, and
  contributed cash is drawn against it. Surplus shows as a paid-through month: paying double in August funds
  September and moves the next buy to October.
- **A tolerance band (default 10% of a monthly contribution)** keeps a near miss on track, since buys never
  match the plan to the euro.
- **The dip gauge measures the target basket, not the holdings:** daily-rebalanced target weights over each
  ETF's close. Contributions and fees don't enter it, so a buy never looks like a rally. Thresholds: −5%
  means "consider pulling the next buy forward", −8% is a deep dip.
- **Prices from Yahoo with a Stooq fallback,** cached per symbol and trading day. Stale prices are marked,
  not hidden.
- **"Where each buy landed" marks dip buys with a ring, not a fill,** so it reads on any position colour
  (one is amber). An optional price line traces the daily close behind the buys, downsampled so it reads
  smooth on a phone while the biggest spikes and drops stay in.
- **Notes come back with the portfolio** (latest five), so Claude sees past decisions without being asked.

## Rules

| ID   | Rule                                                                          | Why                                                           |
| ---- | ----------------------------------------------------------------------------- | ------------------------------------------------------------- |
| R-01 | Target allocations sum to 100%.                                               | Deviation and the dip basket are meaningless otherwise.       |
| R-02 | Cadence and drawdown are pure functions of stored data and an explicit today. | The Hub and Claude must give the same answer on the same day. |
| R-03 | A missing close is carried forward (return 0), never interpolated.            | One missing price must not show as a dip or a spike.          |
