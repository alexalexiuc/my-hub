# Shopping & Deals MD (shopping lists and supermarket deals)

| Status | implemented: deals and list tools, Hub Lists page, deal alerts by email                                   |
| ------ | --------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/{deals,shopping-lists}`, `packages/mcp-server/src/deals` (`/api/deals/mcp`) |
| Worker | `packages/worker/src/deals-list-alerts.ts`                                                                |

## Why

Weekly shopping runs on supermarket discount catalogues, each a stack of page images. Paging through
five of them to find beer, sausage and laundry gel is slow, and a discount alone says little without the price per kg
or litre. Asking Claude "I'm in Metro, I need beer and sausage" should return the matching
offers with prices, price per unit and a link to the catalogue page, from the phone, in the shop.

## What it is

- A private gatherer outside this repo collects the catalogues a few times a week and writes one Markdown table per
  shop and product group, plus `index.json`, into a folder mounted read-only into the mcp-server.
- The deals MCP lets Claude see what the export covers and load only the shop × group tables a shopping list needs.
- Any my-hub user who enables the server reads the same data: it is public catalogue data, not personal.
- Long-lived lists in the same server: groceries, home / chores, personal. A list can be shared with other my-hub
  users (family) or kept personal. Each list has a description of what goes on it, and each user has a default list
  for anything that names no list. Claude adds items as they come up in chat, checks them off when the user buys
  them (or a purchase shows up in Finances), and in the shop the list is a checklist ordered by product type.

- Deal alerts: an item can carry catalogue words ("cârnați", "crenvurști"). After each gatherer run the worker
  emails the list's members the new offers that match, once per catalogue, and again only when an offer is cheaper.

- Perks: discounts a user gets by belonging to a program — a bank card (each card type of a bank), a club, an
  employer, a loyalty scheme. The gatherer writes every program it collects and their offers (standing partner
  discounts and time-limited campaigns) to `perks.json`; each user follows the programs they belong to and only sees
  those offers (`perks_get_discounts`, `perks_manage_programs`).

This replaces the "Products (smart shopping list)" draft: its shopping list is these lists, its discount collection
is the gatherer, and its notification is the deal alerts.

## Goals and non-goals

- **Goal:** answer a shopping list by product type ("sausage", "beer"), not brand, with links the user can check.
- **Goal:** cheap in tokens: a typical question loads 2–5 small files, not every offer.
- **Non-goal:** scraping inside my-hub (because this repo is public and the gatherer's sources and politeness rules
  are kept private).
- **Non-goal:** search tools by product name (because Romanian catalogue names vary — "salam", "cârnați",
  "crenvurști" — and Claude matches them better by reading the group table).
- **Non-goal:** claiming the cheapest price overall (because catalogues only hold promotions, not shelf prices).
- **Goal:** one place for "we need X": any member adds, any member checks off, and nothing is lost between chats.
- **Non-goal:** home inventory (what is in stock, how much is left). _Rejected_ in the earlier Products draft: it
  only works if every finished item is reported, which is too much of a chore to last.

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
- **Which shops and region is data, not code.** Shops differ by country and even by town, so `index.json` carries the
  region, currency and catalogue language (`market`) next to the shops, and the mcp-server adds them to its
  instructions and tool descriptions. It reads them at start and every 10 minutes, not per request; without an
  export the texts stay general. _Rejected:_ shop names written in the texts, because every new shop needed a PR and
  a deploy; and leaving the names out, because a named shop is what makes Claude check deals.
- **Server instructions and keyword-first names.** claude.ai defers tools, so Claude first sees only tool names and
  the server's `instructions`; with names like `deals_get_offers` and no instructions it never checked deals for "a
  shopping list for Metro". The server now sends instructions saying when to use it (grocery shopping, shopping /
  menu / party lists, a named shop, food or drink prices), is titled "Grocery Deals MD", and the tools are
  `grocery_deals_*` with descriptions that open with supermarket, grocery and shopping list, and name the shops.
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
- **Lists live in the deals server.** The list tools (`shopping_list_*`) sit next to the deals tools because a list
  and the offers for it are used together. _Rejected:_ a separate lists MCP, because it is one more connector to
  enable and Claude would have to join the two; and Notes, because notes are personal and searched, not checked off.
- **Lists are Postgres tables, owned by one user, shared by membership.** The owner renames, deletes and shares;
  every member adds, checks and moves items. Sharing needs an existing my-hub account. The default is per member,
  so a shared "Groceries" can be one person's default and not the other's.
- **The list is chosen from descriptions.** Claude picks the list from what the user said and each list's
  description, and falls back to the default; the reply names the list. _Rejected:_ asking every time, because most
  items have an obvious home.
- **Items carry a deals product group** on shopping lists, so the checklist follows the shop layout and a later deal
  watch can look in the right group. Task lists keep no group.
- **Same open text updates, not duplicates.** Adding "milk" when "Milk" is still open updates its quantity / note.
- **Item details live in one open-ended `metadata` JSONB per item** (today `shop`, `url`, `location`, all optional),
  so new keys need no migration; anything lists get sorted or filtered by (a due date) becomes a real column. `url` is
  an online product page (http/https only). `location` is kept as the user gave it (coordinates,
  `geo:` URI, Plus Code, a Google / Apple Maps / Waze / OSM link, or an address) and only turned into a map link when
  shown (`mapsUrlFor`). _Rejected:_ mandatory lat/lng columns, because map apps share short links and Plus Codes that
  can't be resolved offline. Patches merge: a key left out stays, `null` or "" clears it.
- **The Calories weekly-menu groceries live on these lists:** one list model for the week's shop. They go to the
  user's default shopping list and carry `source` = `weekly-menu:<menuId>`, so re-planning replaces only that
  menu's unbought items and deleting the menu removes them. Bought items stay until checked items are cleared.
- **Hub Lists page is a phone checklist:** one list at a time (the last one opened on that device), open items in
  sections by product group in the deals export's group order (shop-aisle order), checked items collapsed below with
  "Clear checked". It refreshes every 20 s while visible, because family may shop from the same list. The Hub reads
  group names and order from the same export (mounted read-only); without it groups sort alphabetically.
  _Rejected:_ live push updates (polling is enough for a few people) and a fixed group list in code.
- **A user always has a default list once they have one,** whatever a create call asks, so an item with no list
  named always has somewhere to go.
- **Deal alerts match words, not embeddings.** An item carries 1–6 catalogue words in Romanian, chosen by Claude
  when it adds the item (editable on the Lists page); an offer matches when a word starts a word of its product name
  (diacritics ignored, long words stemmed), within the item's product group. The shop's type column counts only when
  it is the whole phrase (type "Bere" for "Corona Extra 0.33l"), because some shops print broad categories there
  ("Lactate, ouă") that would otherwise match every row. _Rejected:_ embeddings with the local
  multilingual model: tried on the real export, English and Russian item names found the wrong offers ("sausage" →
  couscous and dog treats), and even with Romanian words the scores of wrong offers (kefir for cheddar, olives for
  olive oil) sat between the right ones, so no threshold separated them; words found every right offer. Also
  _rejected:_ an AI model in the worker (an API key and a cost per run for little gain over words).
- **Watched by default when added directly, not when from a source.** Words alone switch watching on; weekly-menu
  groceries are off unless switched on, or onions would alert every week.
- **One alert per item and catalogue; again only when cheaper.** Sent alerts are stored per item and catalogue
  section; a later catalogue alerts only when its best match beats the best price already sent (per kg / l when
  known, else per pack). The history goes with the item, so an item bought and added again starts afresh.
  Upcoming catalogues count ("from 11.12"); a section is keyed by its catalogue title and dates from `index.json`,
  so it keeps one key before and after it starts.
- **Sent after each gatherer run.** The worker polls the export's `index.json` and works only when it changed; one
  digest per user listing each item's three cheapest new offers and a count of the rest. Opt-out like every email.
- **Live review stays with Claude.** "Check my list against the deals" uses `shopping_list_get` and
  `grocery_deals_get_offers`; no extra tool, because Claude reads the group tables better than any matcher.
- **Markdown returned as text blocks.** Offer tables go back as plain text content, not JSON-wrapped, to save
  tokens.

- **Perks are per program, not per card.** A program is anything that makes someone eligible (card, club, employer);
  an offer lists the programs it applies to with the % for each, and the user sees the best % among the programs
  they follow. _Rejected:_ a "bank cards" model, because memberships and employers give discounts too.
- **Users opt in to programs; nothing is assumed.** The gatherer lists every program it can collect; a user who
  follows none sees no offers, only the list they could follow, and Claude follows a program only after the user
  says they belong to it. Followed programs are a my-hub table (`deals_perk_memberships`); the offers stay in the
  export like the catalogues. _Rejected:_ showing every program's offers to everyone (most users hold none of these
  cards) and a fixed program list in my-hub (the gatherer adds programs).
- **A broad perks look stays small.** Without a query and with more than 25 offers only name, %, conditions and link
  come back, with counts per category; a query (place, category, area) returns addresses and descriptions.

## Rules

| ID   | Rule                                                                                                                                 | Why                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| R-01 | Only files listed in `index.json` are read.                                                                                          | Tool input must never become a file path into the container.                                    |
| R-02 | No export, a wrong format version or stale data is reported, not hidden.                                                             | The user may otherwise shop with offers that ended.                                             |
| R-03 | The export folder is updated in place, never replaced.                                                                               | A replaced bind-mounted folder leaves the container on the deleted one.                         |
| R-04 | Server instructions and tool descriptions use the words supermarket, grocery, shopping list, and name the export's shops and region. | Deferred-tool clients only find the server through them.                                        |
| R-05 | A list and its items are only read or changed by its members; list settings and members only by the owner.                           | Lists are shared between people; a list id must not open someone else's.                        |
| R-06 | An item with no list named goes to the user's default list, and the reply says which list it went to.                                | The user must be able to see and fix a wrong guess.                                             |
| R-07 | "Delete all my data" deletes the lists the user owns (for every member), their memberships and their name on items of other lists.   | It is the user's data; members of their lists lose those lists, as with any owner-deleted list. |
| R-08 | A watched item is alerted at most once per catalogue section, and a later section only when it is cheaper than the best sent.        | Repeating the same promotion every run is noise; a better deal is news.                         |
| R-09 | Deal alerts go only to members of the item's list, and only links from the export (http/https) become anchors in the email.          | Lists are private to their members; the export is outside this repo's control.                  |
| R-10 | Perk offers are shown only for programs the user follows; following needs the user to say they belong to it.                         | Discounts the user can't get are noise, and a card someone holds is personal.                   |
| R-11 | "Delete all my data" deletes the user's followed programs.                                                                           | It is the user's data.                                                                          |

## Open questions

- [ ] Price history by product type (from the gatherer's database), and regular shelf prices for comparison.
