# Calories

| Status | implemented                                                                                                                                                                                                 |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/{calories,measurements}`, `packages/shared/src/utils/{calories,weight-goal}.ts`, `packages/hub/src/app/calories`, `packages/mcp-server/src/calories`, `calories-domain` skill |

Weekly and monthly report emails: `hub/feature-email-notifications.md`.

## Why

Losing (or gaining) weight at a chosen rate needs a daily calorie range and honest feedback on whether the
plan is working. Calorie apps were tried, but they make logging a chore: search a database, pick a portion,
repeat for every meal. The main reason for this one is to take a picture of the food and have Claude write
the result into the app, or log it from one sentence. Claude also plans the week's meals, prep notes and
shopping list around training days. The Hub answers "how much is left today?" and "is it working?".

## What it is

- **Profile and targets:** sex, age, activity, height and weight, a goal (lose / maintain / gain at a weekly
  rate, optionally a goal weight), gym days with a calorie bonus, and a training time band. From these, each
  day gets a calorie range (floor to ceiling).
- **Logging** meals (Claude or the Hub, with "log again" and favourites) and body measurements.
- **Today:** what's left, the next planned meal, the last 7 days. **Progress:** adherence, streaks, the
  weight trend against the goal, a month calendar.
- **Weekly menu:** Claude plans the week (meals, ingredients, prep notes, groceries); the user ticks meals
  as eaten, which logs them. The groceries go on the user's shopping list (Shopping & Deals), tagged with the menu.

## Goals and non-goals

- **Goal:** logging a meal takes one sentence, one photo, or one tap for a repeat.
- **Goal:** honest feedback. Progress reflects the whole goal, not a forgiving week, and is judged on the
  weight trend, not today's scale.
- **Goal:** Claude, the Hub and the emails give the same numbers for the same day.
- **Non-goal:** a food database or barcode scanning. Claude estimates.
- **Non-goal:** recipes. Ingredients are free text per dish (quantities inline), not a recipe model.

## Decisions

- **Weight lives in measurements, not the profile;** targets use the latest weigh-in. The profile form still
  shows and edits weight, because every target depends on it.
- **Cumulative goal progress from a stored baseline.** _Rejected:_ re-anchoring each week, which silently
  forgave misses: a week ending 1 kg over became next week's start, and a month of misses still read "on
  track". The baseline moves only when the goal changes or the user taps "Restart from today".
- **Judged on a smoothed trend (EMA, α = 0.1 per day elapsed).** Daily weight swings 1–1.5 kg on water alone,
  more than a goal moves in a week. Decay per day, not per reading, so the trend doesn't depend on how often
  someone weighs in. Charts use a real time axis.
- **A measurement can carry one photo (Hub only),** e.g. a progress picture with a weigh-in. The browser
  re-encodes it to a JPEG of at most 1600 px (a few hundred KB, EXIF/GPS dropped); it is stored on the server's
  disk (Docker volume, backed up nightly), not S3, until its size says otherwise. Not exposed over MCP.
- **Training time is a band (morning / midday / evening), not a clock time.** What changes a plan is only
  which meals fall before and after the session. One band per user; per-day timing is deferred until it is
  shown to vary. When gym days are set but no band, Claude asks.
- **Meal order follows the band** (pre/post-workout around the meal after the session) everywhere meals are
  listed. Display only.
- **The menu plans for variety;** repetition is opt-in (a known staple, or batch cooking stated in the prep
  notes). A first menu has no history to read, so variety is stated as the default.
- **The shopping list is written by Claude and edited by the user,** never derived from ingredients.
- **A menu's groceries live on the user's shopping list,** not in a menu-only list: one list for the week's
  shop, shared with family when the list is shared, checked off in one place. Each item carries the menu as its
  `source`, so the menu replaces only its own items. _Rejected:_ a separate menu list (two lists to shop from)
  and copying the old menu lists over (their data was not worth keeping).
- **The profile is readable as a tool, not only as a resource.** Several MCP clients never load resources,
  so Claude could write the profile but not read it back.
- **A day is judged against its own range,** including the gym-day bonus, everywhere (Today, Progress, the
  menu, MCP, reports).

## Rules

| ID   | Rule                                                                                                                                                                                                                                                                                                           | Why                                                                                                                                      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| R-01 | One menu per user per week, and a week starts on Monday. Re-planning keeps passed days and ticked slots, and replaces the rest. One meal per day and slot.                                                                                                                                                     | Day numbers count from Monday (any other start shifts every meal to the wrong date); re-planning mid-week must not erase what was eaten. |
| R-02 | A day that has passed is read-only as a plan (no add, edit, remove), but a meal can still be logged on it.                                                                                                                                                                                                     | Adherence is scored against the plan; a plan rewritten after the fact scores itself. Logging late only makes the record more accurate.   |
| R-03 | A finished day keeps the calorie range it had, frozen before any write that would move it.                                                                                                                                                                                                                     | A later goal change or weigh-in must not re-judge past days.                                                                             |
| R-04 | "Today" is the user's today (profile timezone); without one, use the widest bound, never the server's date.                                                                                                                                                                                                    | A meal logged late at night through Claude must land on the right day.                                                                   |
| R-05 | Clearing a field clears it: `null` means clear, a missing field means leave alone.                                                                                                                                                                                                                             | Previously a saved calorie count could never be removed, and the save reported success.                                                  |
| R-06 | A blank menu title or note is stored as null, whichever client sent it.                                                                                                                                                                                                                                        | "Nothing" needs one representation.                                                                                                      |
| R-07 | A menu's groceries are written by Claude, which replaces the menu's unbought ones (never appends); bought ones stay and are not added again; something already open on the list is updated, not duplicated. Deleting a menu removes its unbought groceries. The user adds, ticks and removes items in the Hub. | Re-planning would otherwise stack lists or re-add what was already bought; deriving it from ingredients was rejected (see Decisions).    |
| R-08 | Logging a planned meal writes the journal entry and the tick in one transaction; re-logging never duplicates; undo removes both.                                                                                                                                                                               | A tick without its meal (or the reverse) is the desync this prevents.                                                                    |
| R-09 | Saving the profile writes a weight measurement only when the weight changed.                                                                                                                                                                                                                                   | Re-saving must not stamp duplicates into the weight history.                                                                             |
| R-10 | The gym-day bonus resolves to its default (300) when unset.                                                                                                                                                                                                                                                    | An unset column must not read as "no bonus" while the planner applies 300.                                                               |

## Scenarios

- **Two weeks of a 1 kg/week loss goal** target 2 kg down from the baseline, whatever the scale did in
  between.
- **A one-day water-weight spike** moves the goal verdict by a fraction of what it moves the scale.
