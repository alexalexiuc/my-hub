# Data explorer

| Status | draft. Nothing built |
| ------ | -------------------- |
| Code   | none                 |

## Why

Claude writes most of the data, and occasionally writes it wrong (a duplicate meal, a mistyped amount). When
the feature's own page has no way to fix that particular field, the only fix is SQL on the server. A raw view
of the user's rows with edit and delete would cover every such case.

## What it would be

A Hub page listing the user's rows per table, with paging, sorting, search, edit and delete.

## Goals and non-goals

- **Goal:** fix any wrong record without SSH.
- **Non-goal:** analytics or charts; each feature's own page does that.
- **Non-goal:** arbitrary SQL from the browser.

## Rules

| ID   | Rule                                                   | Why                                                                  |
| ---- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| R-01 | A user only ever sees and edits their own rows.        | Several users share the database.                                    |
| R-02 | Writes go through the shared services, not raw tables. | Domain rules (balances, menu ticks) must hold whoever edits the row. |

## Open questions

- [ ] Is this still needed? Since this was written, each feature's Hub page gained full editing. If raw
      edits are no longer needed, this spec can be removed.
