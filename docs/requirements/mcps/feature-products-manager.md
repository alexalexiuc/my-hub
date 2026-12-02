# Products (smart shopping list)

| Status | draft. Nothing built; the shape below replaces an earlier home-inventory design |
| ------ | ------------------------------------------------------------------------------- |
| Code   | none                                                                            |

## Why

Local markets run discounts all the time, and nobody checks every flyer for the things they actually buy.
The goal is a shopping list that watches the markets: keep a list of what is needed (or bought regularly),
get notified when one of those is on sale somewhere, and let Claude say what to buy and where.

## What it would be

- A shopping list of wanted products, kept through Claude or the Hub.
- Regular collection of discounts from local markets.
- A notification when a product on the list is discounted, and Claude answering "what should I buy this
  week, and where?" from the list and the current offers.

## Goals and non-goals

- **Goal:** zero upkeep beyond the list itself.
- **Goal:** the notification comes to the user; nobody has to check.
- **Non-goal:** home inventory (what's in stock, how much is left). _Rejected:_ the first design tracked
  stock, but it only works if every finished item is reported to Claude, which is too much of a chore to
  last.

## Open questions

- [ ] Which markets, and how are their offers collected (website, flyer PDF, an API)?
- [ ] Notification channel: email (as today) or something faster?
- [ ] Is a product matched by name, by category ("any coffee beans"), or by a specific brand?
- [ ] Should the weekly menu's shopping list (calories) feed into it?
