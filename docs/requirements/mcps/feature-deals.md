# Grocery Deals MD (supermarket deals)

| Status | implemented                                                                              |
| ------ | ---------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/deals`, `packages/mcp-server/src/deals` (`/api/deals/mcp`) |

## Why

Weekly shopping in Moldova runs on discount catalogues (Kaufland, Linella, Local, Metro, Nr1), each a stack of page
images. Paging through five of them to find beer, sausage and laundry gel is slow, and a discount alone says little
without the price per kg or litre. Asking Claude "I'm in Metro, I need beer and sausage" should return the matching
offers with prices, price per unit and a link to the catalogue page, from the phone, in the shop.

## What it is

- A private gatherer outside this repo collects the catalogues a few times a week and writes one Markdown table per
  shop and product group, plus `index.json`, into a folder mounted read-only into the mcp-server.
- The deals MCP lets Claude see what the export covers and load only the shop × group tables a shopping list needs.
- Any my-hub user who enables the server reads the same data: it is public catalogue data, not personal.

## Goals and non-goals

- **Goal:** answer a shopping list by product type ("sausage", "beer"), not brand, with links the user can check.
- **Goal:** cheap in tokens: a typical question loads 2–5 small files, not every offer.
- **Non-goal:** scraping inside my-hub (because this repo is public and the gatherer's sources and politeness rules
  are kept private).
- **Non-goal:** search tools by product name (because Romanian catalogue names vary — "salam", "cârnați",
  "crenvurști" — and Claude matches them better by reading the group table).
- **Non-goal:** claiming the cheapest price overall (because catalogues only hold promotions, not shelf prices).

## Decisions

- **Files, not tables.** The export is Markdown + `index.json` on a mounted folder; my-hub has no deals tables.
  _Rejected:_ importing into Postgres, because nothing is user-owned and the gatherer keeps its own history database.
- **Split by shop and product group.** Matches the two ways the data is asked for: "in shop X" and "item Y anywhere".
  _Rejected:_ one file per catalogue (loads unrelated groups) and one file per group across shops (loads unrelated
  shops).
- **Shops and product groups come from the export.** The gatherer defines them and `index.json` lists them; my-hub
  keeps no copy, so a new group or shop needs no my-hub change. Claude learns the ids from the overview, and an
  unknown id is answered with the current list. _Rejected:_ a fixed group enum in the tool schema, because it silently
  rejected anything the gatherer added later.
- **Server instructions and keyword-first names.** claude.ai defers tools, so Claude first sees only tool names and
  the server's `instructions`; with names like `deals_get_offers` and no instructions it never checked deals for "a
  shopping list for Metro". The server now sends instructions saying when to use it (grocery shopping, shopping /
  menu / party lists, a named shop, food or drink prices), is titled "Grocery Deals MD", and the tools are
  `grocery_deals_*` with descriptions that open with supermarket, grocery, shopping list, Moldova and the shop names.
  _Rejected:_ only renaming the tools, because keyword search still needs the user to mention deals; and keeping
  the old `deals_*` names as aliases, because they were live for hours only and would double the tool list and keep
  the unhelpful names in keyword search.
- **`neededBy` filters by catalogue section dates.** The gatherer lists each section's validity in `index.json`; with
  `neededBy` the reader drops sections not valid that day and warns per shop, naming the expected next catalogue.
  Older exports without section dates are returned unfiltered with a warning. _Rejected:_ only flagging, because the
  ended offers would still cost tokens and invite wrong advice.
- **The next-catalogue date comes from the gatherer.** The real start date when the next catalogue is already
  published; otherwise an estimate (Kaufland: next Thursday; others: the day after the current one ends). my-hub only
  relays it. _Rejected:_ guessing from the gaps between past catalogues, because there was no history to show any
  shop leaves gaps.
- **Markdown returned as text blocks.** Offer tables go back as plain text content, not JSON-wrapped, to save
  tokens.

## Rules

| ID   | Rule                                                                                                                 | Why                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| R-01 | Only files listed in `index.json` are read.                                                                          | Tool input must never become a file path into the container.            |
| R-02 | No export, a wrong format version or stale data is reported, not hidden.                                             | The user may otherwise shop with offers that ended.                     |
| R-03 | The export folder is updated in place, never replaced.                                                               | A replaced bind-mounted folder leaves the container on the deleted one. |
| R-04 | Server instructions and tool descriptions name the shops and the words supermarket, grocery, shopping list, Moldova. | Deferred-tool clients only find the server through them.                |

## Open questions

- [ ] Price history by product type (from the gatherer's database), and regular shelf prices for comparison.
