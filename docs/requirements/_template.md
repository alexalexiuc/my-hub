# <Feature name>

| Status | draft · in-progress · implemented                                   |
| ------ | ------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/<domain>`, `packages/hub/src/app/<…>` |

<!--
This spec records what the code cannot: why the feature exists, what it is deliberately not, and why it
works the way it does. Do not list tools, routes, components, columns or files. `list-tools`, `pnpm inventory`
and the code answer that, and a copy goes stale. Keep the whole file under ~150 lines.
-->

## Why

<!-- The problem, from the user's side: what was being done before, what was annoying or impossible, what
using this should feel like. 2–5 sentences. -->

## What it is

<!-- What the user does with it, in 2–5 sentences or bullets. Name the surfaces (Hub page, MCP, email),
not their parts. -->

## Goals and non-goals

<!-- Goals: what it must be good at. Non-goals: what it deliberately does not do, and why. Non-goals stop a
future change from "completing" the feature in a direction that was rejected. -->

- **Goal:** …
- **Non-goal:** … (because …)

## Decisions

<!-- Choices someone could reasonably make differently. One bullet each: the choice, why, and what was
rejected. Add one when a change makes or reverses a decision. Not for choices the repo-wide rules in
CLAUDE.md already make. -->

- **<Choice>.** Why. _Rejected:_ <alternative>, because …

## Rules

<!-- Behaviour a change must not break, each with its reason. Stable IDs (R-01, R-02, …), never reused or
renumbered; code and tests may cite them. A rule without a reason is a sign the reason is not known yet: ask,
or mark it "(why: unknown)". -->

| ID   | Rule | Why |
| ---- | ---- | --- |
| R-01 | …    | …   |

## Scenarios

<!-- Optional. Worked examples with real numbers for behaviour that is easy to get subtly wrong. Not a
test checklist: tests hold those. -->

## Open questions

- [ ] …
