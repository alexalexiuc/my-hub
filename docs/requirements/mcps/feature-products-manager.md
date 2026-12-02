# Products (home inventory and shopping)

| Status | draft. Nothing built |
| ------ | -------------------- |
| Code   | none                 |

## Why

"Do we have olive oil?" and "what do I need to buy?" are answered today by looking in the cupboard or
guessing. Telling Claude "I bought 2 bottles of olive oil" or "used the last of the pasta" in passing is
cheap, and if that kept a running stock, Claude could produce the shopping list from what is running low.

## What it would be

A catalog of products the user buys (unit, usual store, minimum stock), what is at home now and where
(fridge, pantry, freezer), and a shopping list, driven mainly through Claude.

## Goals and non-goals

- **Goal:** "what do I need to buy?" gives low-stock items plus the current list in one answer.
- **Goal:** describing a shopping trip in plain words updates both the list and the stock.
- **Non-goal (first version):** barcode scanning.

## Open questions

- [ ] Is this still wanted? The weekly menu already produces a shopping list (calories); should products
      build on that rather than stand alone?
- [ ] Does marking an item bought update stock automatically?
- [ ] Is the catalog private per user or shared by a household?
- [ ] Expiry dates: track and warn, or leave out?
