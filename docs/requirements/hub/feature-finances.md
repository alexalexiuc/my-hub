# Finances

| Status | implemented                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/finances`, `packages/hub/src/app/finances`, `packages/mcp-server/src/finances`, `finances-domain` skill |

Related: `feature-finance-reports.md`, `feature-finances-deposit.md`, `feature-finances-portfolio.md`.

## Why

Money is spread over several banks, cash, cards, a loan, deposits and accounts in more than one currency (MDL,
EUR, RON). Several budgeting apps were tried (mobile and online); none let an AI do the work. The main reason
for this one is the MCP integration: Claude logs spending from a sentence or a receipt photo, and answers
questions about it ("how much did we spend on food this quarter?", "can we afford X this month?"). The Hub
is for looking, correcting and planning.

## What it is

A shared **budget** (one or more members) with accounts, categories, payees and transactions; a **monthly
plan** for what the month's income should cover; goals; cashflow, net worth and reports. Transactions come
mostly through the Finances MCP; the Hub is for looking, correcting and planning.

## Goals and non-goals

- **Goal:** logging a purchase in chat takes one sentence or one photo, with payee, category and items filled
  in.
- **Goal:** every number is explainable. Sums are exact, and the pages that compute something show how ("How
  is this calculated?").
- **Goal:** multi-currency without lies. Each account lives in its own currency; MDL is only the reporting
  view.
- **Non-goal:** bank sync or statement import. Claude is the input.
- **Non-goal:** investment tracking inside net worth; the ETF portfolio is standalone (see its spec).

## Decisions

- **Chat-first entry.** The Hub widget was rebuilt from a quick-add form into a glanceable dashboard
  (budget bar, available money, portfolio, loans, needs-attention), because in practice transactions are
  logged through Claude.
- **A transaction's amount is in its account's currency; the budget-currency value is frozen when it is
  written.** Later rate moves change net worth only, never past spending, cashflow or budgets.
- **Transfers between currencies store both legs.** What left one account and what arrived in the other are
  both facts, and the effective rate (bank spread included) is derived. A cross-currency transfer without the
  received amount is refused, never guessed.
- **A missing exchange rate is an error, never 1.0.** A silent 1:1 EUR→MDL turns a 50 EUR purchase into
  50 MDL.
- **Each currency can have an official rate source, which wins for its pairs.** MDL pairs use the National Bank of
  Moldova's daily rate (BNM): the free market-rate API was about 1.2% off it, so every EUR balance and net worth in MDL
  was wrong against the bank's own figures. Any other pair, or a day the official source can't answer, falls back to
  the free API. A source only serves pairs that include its own currency: central banks fix rates at different times,
  so a cross rate built from one bank's sheet (EUR→USD from BNM) is not that pair's official rate. Each cached rate records its source and is never refetched; rates cached before the official source existed stay marked as the fallback API's, and correcting them is a one-off backfill, not something the lookup does.
- **Loan balances come from the amortization schedule** (interest-bearing loans), because transaction sums
  mix principal and interest. One helper decides what is a liability; money lent out is an asset.
- **Balance corrections are their own transactions and are excluded from flows.** A correction fixes the
  balance without pretending to be income or spending.
- **A refund is income linked to the expense it gives back** (a friend's share of a bill, a shop or school
  refund). Reports subtract it from that expense, in the expense's category, payee and month, and do not count it as
  income; the expense shows what came back. Income without a link stays income even when it has a category, so gifts,
  allowances and sales are never mistaken for refunds. Balances and per-account flows keep the real movements.
- **Budgets are shared by membership,** so a household works on one budget. The creator can never be
  removed.
- **Receipts are itemized after logging** (a separate tool), and each write reports when an expense has no
  items, so a dropped itemization is visible right away.
- **Any budget member can edit any payment and its items through Claude,** also one somebody else added, because the
  person with the receipt is often not the one who paid or logged it, and its items may show that the category or payee
  is wrong. Deleting through Claude stays limited to the member who added it, because it cannot be undone.
  _Rejected:_ only the member who added the payment changing it, which blocked scanning a bill for a shared payment.
- **A logged shop purchase checks off the shopping list.** Finances has no server instructions, so the receipt tools
  (add transactions, itemize) tell Claude to check off the bought items on the Shopping & Deals lists when that
  connector is on (`feature-deals.md`); items it is unsure about stay open.
- **A receipt can be scanned from the Hub, but the reading happens outside it.** The Hub passes the photo to a private
  service on the host over a unix socket and shows what it read. The reader stays
  out of this repo, and each photo costs a paid reading, so scanning is off for every user and turned on per user only in
  the database (`users.receipt_scan_enabled`). _Rejected:_ a setting in the Hub, because a user could turn it on.
  The page already knows it when it is first drawn, so the scan buttons never appear late.
- **Scanning a receipt never makes the user wait.** On a phone the button opens the camera; as soon as the photo is
  saved, Done is the main button. Reading and matching go on without the window, and whoever stays sees the result in
  it. The reading is approved by default and stays on the receipts page to look over, with doubtful ones marked.
  _Rejected:_ asking for a confirmation on every scan, because it costs more effort than the rare mistake; offering Done
  only with the result, because then people wait for it.
- **The scan window looks like a camera app, and each action has its own shape:** a round shutter, small squares for the
  gallery and past receipts, full-width rows for what can be done with a receipt. _Rejected:_ a set of equal buttons,
  because nothing showed which one is next.
- **Several photos chosen together are separate receipts.** A receipt too long for one photo gets its other parts added
  afterwards. _Rejected:_ asking what the photos are first, because most receipts fit in one photo.
- **Scanned receipts have their own page, with the ones still being read on top.** It is in the menu only for users who
  may scan.
- **The receipts page can be searched and filtered** by shop or item, date, not checked yet, and without a payment. The
  search also knows the payee's name, because a receipt often shows only the company. The filters stay on top while the
  list scrolls.
- **A doubtful receipt stays marked until the user says it is right.** Nothing depends on it: the payment is added
  either way and is not changed by the check.
- **A bad photo can be retaken after opening the receipt,** also one that could not be read. The new photo takes the old one's place, and the receipt is read again.
- **A scan can be discarded,** right after it is taken or later, also one that could not be read. It asks first and
  then deletes the photo for good, together with a payment made from it; a payment that was already there only loses the
  receipt's items. _Rejected:_ hiding it and keeping the photo, because people expect a discarded photo to be gone.
- **On phones scanning is half of the bottom bar's add button,** for users who may scan; others keep the plain one.
- **The same item at the same price is one line with a count,** on the receipt and on its payment, even when the till
  printed it several times. Weighed items stay apart.
- **A scanned receipt finds its payment by itself, whichever comes first.** It is matched when it is read and again when
  an expense is added: same day, same amount, and at most 15 minutes apart when both have a time.
  A till's clock can be ten minutes off, while an order bill is often printed longer than that before paying. Shop names
  are not compared, because a receipt often has the company's name and the bank the shop's. The items are added to the
  payment; if it already has items, only the link is made.
- **A receipt without a payment adds one itself.** Cash is added at once, because no bank will ever report it. A card
  receipt waits an hour for the bank's entry first; if that arrives later still, it replaces the payment made from the
  receipt. Cash goes to the only cash account in the receipt's currency; otherwise the account the user chose last is
  used, and until there is one the receipt asks. The category is the shop's usual one, and an unsure one gets the label
  `check`. Nothing is added by itself when the same purchase may already be there (within 30 minutes),
  when the receipt is over 7 days old, or when the user removed or deleted the payment before. _Rejected:_ adding card payments at once, because the bank's
  entry usually comes within minutes and names the right card.
- **Bank messages are added without AI.** The payee is found by name or alias and the category is its usual one. An
  unknown spelling gets its own payee, no category and the label `check`; merging that payee into the right one teaches
  the spelling. Collected cashback paid into the account is income from the payee "Cashback"; the cashback a purchase
  message mentions is only noted on that purchase. _Rejected:_ Claude deciding per payment, which was slower and
  sometimes picked the wrong shop.
- **A receipt settles a payment labelled `check`.** Its items show what was bought, which the bank's message does not. A
  model picks from the existing categories and payees only, once per receipt; what stays unclear keeps the label. When
  Claude adds the items in a chat, it is asked to do the same.
- **When two could fit, nothing is matched and the user picks.** The user can also change or remove a match, and a receipt
  they have decided about is never matched automatically again. _Rejected:_ taking the closest one, because a wrong match
  is harder to notice than a missing one.
- **The user can link several receipts to one payment,** because one purchase can come with two papers: a restaurant's
  order bill and the fiscal receipt. The list of payments says which ones already have a receipt. The items stay those
  of the first one. Matching never adds a second receipt by itself. _Rejected:_ moving the payment to the new receipt,
  because the other one would look unpaid.
- **Payees have aliases.** Card statements name the same shop many ways; a payee matches by name or any
  alias before a new one is created.
- **The monthly plan tracks itself.** Income to the plan's income account raises what's available, and
  spending in a planned category or account fills that line. Plan lines never change account balances; only
  transactions do.
- **"Available" = included accounts (bank and cash by default) minus liabilities, at today's rate;** "spare"
  subtracts what is still planned but unspent, and overspending one category never adds spare.

## Rules

| ID   | Rule                                                                                                                                                   | Why                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| R-01 | Every cross-account sum uses the frozen budget-currency value; per-account figures stay in the account currency.                                       | Reports must not move when exchange rates do.                                      |
| R-02 | An account's currency can change only while it has no transactions.                                                                                    | Existing amounts would silently change meaning.                                    |
| R-03 | Clients never send derived money fields (rates, reporting value, balances).                                                                            | One place computes money; the Hub and Claude cannot disagree.                      |
| R-04 | Every transaction write updates payee stats and the monthly plan.                                                                                      | Otherwise the plan and payee totals drift from the ledger.                         |
| R-05 | Duplicate detection warns, never blocks.                                                                                                               | Two identical coffees on one day are real; Claude asks instead of refusing.        |
| R-06 | Every figure the Hub explains ("How is this calculated?") lists the same rows the figure uses.                                                         | An explanation from a second source drifts and stops being true.                   |
| R-07 | Only income can be a refund, of a non-correction expense; an expense with refunds cannot be deleted or retyped.                                        | A refund must never end up linked to nothing or counted twice.                     |
| R-08 | The receipt reader gets the user id from the session only, and answers only for that user's own scans.                                                 | The reader trusts the Hub; a client-sent id would open other users' photos.        |
| R-09 | A scanned receipt never changes the amount or date of a payment it did not make, and its category or payee only while the payment is labelled `check`. | The bank's record is the truth, and a choice without that label is the user's own. |

## Scenarios

- **Cash MDL → EUR wallet:** 6,033.03 MDL out, 300 EUR in. Cash −6,033.03 MDL, EUR +300 EUR, effective rate
  20.1101. No expense; cashflow and spending unchanged.
- **50 EUR on the EUR account:** stored as 50 EUR; category spending grows by 50 × that day's rate in MDL and
  stays so when the rate moves later.
- **100 RON paid from the EUR account:** stored in EUR at that day's RON→EUR rate; the 100 RON, the rate and
  its source are kept with it.

## Open questions

- [ ] Portfolio on the widget shows all-time return, not year to date. Is a true YTD figure wanted?
