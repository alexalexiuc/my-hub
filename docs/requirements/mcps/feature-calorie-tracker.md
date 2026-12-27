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

- **Profile and targets:** sex, birth date (or age), activity, height and weight, a goal (lose / maintain / gain at a weekly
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
- **The birth date is stored, the age worked out from it.** A typed age stays wrong until someone remembers to
  change it. A plain age is still accepted from Claude and kept on older profiles, because a birth date can't be
  worked out from it. Claude reads only the age: the date is not needed for any answer.
- **Cumulative goal progress from a stored baseline.** _Rejected:_ re-anchoring each week, which silently
  forgave misses: a week ending 1 kg over became next week's start, and a month of misses still read "on
  track". The baseline moves only when the goal changes or the user taps "Restart from today".
- **Judged on a smoothed trend (EMA, α = 0.1 per day elapsed).** Daily weight swings 1–1.5 kg on water alone,
  more than a goal moves in a week. Decay per day, not per reading, so the trend doesn't depend on how often
  someone weighs in. Charts use a real time axis.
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
- **A gym day's calorie bonus goes to carbs.** The extra calories fuel the session and refill glycogen;
  protein needs follow body weight, not the day. _Rejected:_ spreading it over all macros in proportion, which
  puts about half of it into protein and fat that training doesn't use. Before this a gym day raised calories
  but no macro, so its macros could not add up.
- **One date can differ from the weekly gym days.** The user's word on that date is kept apart from both the
  schedule and the frozen ranges, so removing it brings the schedule's answer back, even for a past day.
  _Rejected:_ writing it into the frozen range, which loses what the schedule said.
- **TDEE is also measured, from intake and the scale, and only proposed.** The formula never learns from the
  result. The measured value needs enough weigh-ins and logged days to mean anything, so below the thresholds
  Claude gets no number at all, and above them the target still changes only when the user agrees.
- **A measured TDEE already contains the training,** so the suggested rest-day target leaves room for the
  gym-day bonus and the week averages the goal. The room is for the sessions trained in the measured days.
  _Rejected:_ adding the bonus on top, which counts it twice; and counting the scheduled sessions, which
  leaves the week under the goal when some are skipped.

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
| R-11 | Claude corrects a logged meal by updating it (calories, macros, description, type, time eaten), not by deleting and logging it again.                                                                                                                                                                          | Corrections ("it was baked, not fried") were the most awkward part of logging.                                                           |
| R-12 | A meal logged as items stores each item with its own numbers. Top-level totals are optional; one that disagrees with the items, or a macro given only for the whole meal, is refused. The items are saved together or not at all.                                                                              | A total that was silently dropped lost numbers the caller thought it had saved.                                                          |
| R-13 | A meal logged after the fact carries when it was eaten, which sets its day (user's timezone), its order in the day and its default slot. A time in the future is refused.                                                                                                                                      | Late-logged meals got the time they were typed in, not when they were eaten.                                                             |
| R-14 | Numbers Claude reads are rounded: macro sums to 0.1 g. Besides room under the ceiling, it gets room above the floor (`remainingToMin`).                                                                                                                                                                        | `5.099999999999994 g` is noise; "85 left" under the ceiling hid that the floor was already met.                                          |
| R-15 | A gym day's carbs goal is the profile's plus the bonus ÷ 4 g (300 kcal = 75 g); protein and fat goals stay the same. The profile's carbs goal is the rest-day base.                                                                                                                                            | A gym day's macros must add up to its calories (see Decisions).                                                                          |
| R-16 | Meal text and macros from Claude keep the Hub's input limits.                                                                                                                                                                                                                                                  | Whatever Claude saves, the Hub form must be able to save back.                                                                           |
| R-17 | A gym day set for one date wins over the weekly schedule everywhere (Claude, Hub, menu, reports), one per user and date; later schedule changes leave it alone.                                                                                                                                                | The schedule said "gym" on days the user did not train, and the target was 300 kcal too high.                                            |
| R-18 | A period's target and room left skip past days with nothing logged; today and later dates always count. The average is over logged days only, and how many were logged is reported.                                                                                                                            | Two forgotten days read as 5,600 kcal of room; leaving today out made the room go up at breakfast.                                       |
| R-19 | Without a date Claude reads the newest meals first, by day and then time eaten; within a date, morning to evening.                                                                                                                                                                                             | Asking for "the last meals" returned the oldest ones; a dinner added later to a past day must not read as the newest.                    |
| R-20 | Measured TDEE: 28 finished days, at least 8 weigh-in days spanning 14 days, intake averaged from the first weigh-in to the last, at least 80% of those days logged; a suggestion moves the target at most 100 kcal a week, counting what it already moved.                                                     | Three weigh-ins and estimated meals can be off by hundreds of kcal.                                                                      |
| R-21 | A profile has a birth date or a fixed age, never both: saving a birth date drops the age, and any age but the one it gives is refused while there is a birth date. Each day's range uses the age on that day.                                                                                                  | A stored age next to a birth date would be ignored without a word; a birthday must not re-judge the days before it (R-03).               |

## Scenarios

- **Two weeks of a 1 kg/week loss goal** target 2 kg down from the baseline, whatever the scale did in
  between.
- **A one-day water-weight spike** moves the goal verdict by a fraction of what it moves the scale.
- **A 300 kcal gym day** with a 340 g carbs goal reads 415 g of carbs, while protein and fat goals do not move.
- **A skipped session on a scheduled gym day** drops that day from 3,100 to 2,800 kcal and its carbs goal from
  415 g to 340 g.
- **0.03 kg lost a day while eating 2,700 kcal** measures a TDEE of 2,931.
- **85 kcal left under the ceiling** reads `remainingToMin` −15: the floor is already met.
