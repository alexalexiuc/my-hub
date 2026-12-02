# Apiary

| Status | removed. The proof of concept (MCP server, Hub page, tables and data) was deleted; this is kept for a rewrite |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| Code   | none. The last version is in git history before the removal                                                   |

## Why

A beekeeper with hives spread over several yards (physical locations) keeps the state of each hive in their
head or on paper: when it was last inspected, which treatment is still running, what to bring on the next
visit. In the field, with gloves on, typing into forms is impractical; telling Claude "inspected hive 12,
queen seen, calm" or "I'm heading to yard X, brief me" is not.

## What it would be

Yards, hives, a typed event log per hive (inspection, treatment, feeding, harvest, relocation, queen event,
note) and tasks for a hive, a yard or general errands. Mainly driven through Claude; the Hub shows the same
data.

## Goals and non-goals

- **Goal:** each common field question is one Claude call:

  | Beekeeper says                    | One call         |
  | --------------------------------- | ---------------- |
  | "I moved 40 hives to Pădurea 1"   | bulk move        |
  | "I'm heading to yard X, brief me" | yard briefing    |
  | "Fix the platform at Câmpul 2"    | yard-scoped task |
  | "Buy 50 kg of sugar"              | general task     |

- **Goal:** the server answers "what's overdue" and "which treatments are active" itself, so Claude doesn't
  have to work them out from raw logs.
- **Non-goal (first version):** harvest reporting across seasons (TODO.md has it as a later idea).

## Decisions (from the proof of concept)

- **Yards as a first-class concept**, because a beekeeper visits a place, not a hive.
- **Typed logging tools per event kind** rather than one generic "log", so Claude fills the fields that
  matter for that kind (e.g. a treatment's duration, which makes "active treatments" computable).
- **A task belongs to a hive, a yard or nothing, never two.**

## Why it was removed

It was built for the owner's father, a beekeeper. Using it needs an AI client that can connect to MCP
servers, which today means a paid Claude subscription, too much for one user at this stage. Speaking
Romanian to Claude also didn't work well, and typing in the field is too slow, which defeats the point of a
chat-first tool. It may come back if voice in Romanian improves or MCP becomes available on a free tier.
