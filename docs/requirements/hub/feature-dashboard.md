# Home dashboard

| Status | implemented                                                                        |
| ------ | ---------------------------------------------------------------------------------- |
| Code   | `packages/hub/src/app/page.tsx`, `packages/hub/src/components/{dashboard,widgets}` |

## Why

The Hub is opened on the phone for a quick glance: how much can I still eat today, how much is left to
spend this month, when is the next trip. Opening each feature for that is several taps and page loads. The
home page answers those glances itself and is the way into each feature.

The calorie pages are described in `mcps/feature-calorie-tracker.md`.

## What it is

- **Widgets** for what changes daily: the current or next trip, this month's money left (Finances), and
  today's calories with a quick meal add (Calories).
- **App cards** into each feature, and **Setup** links (MCP Control, Invites).

## Goals and non-goals

- **Goal:** the daily glance needs no second tap.
- **Goal:** one action from home: add a meal.
- **Non-goal:** a configurable widget board. The set is small and fixed. (why: unknown — confirm)

## Decisions

- **The Travel widget appears only when a trip is ongoing or upcoming,** ongoing first, so it takes no space
  between trips.
- **Widgets compute with the same shared functions as their feature pages,** so the remaining calories or
  money at home always equals what the feature page shows.

## Rules

| ID   | Rule                                                                  | Why                                                        |
| ---- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| R-01 | A widget's number matches its feature page's number for the same day. | Two different "remaining" figures make both untrustworthy. |
| R-02 | Each widget loads independently and shows its own skeleton.           | One slow feature must not blank the page.                  |
