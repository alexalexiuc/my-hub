# Email notifications and calorie reports

| Status | implemented                                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/{notifications,email}`, `packages/worker/src/poll.ts`, `worker-email-reports` skill |

## Why

Logging meals every day only pays off if someone looks back at the week: did I stay on target, is the weight
moving, what should change next week. That review doesn't happen if it depends on remembering to open a page.
An email that arrives on its own on Monday morning does the looking back for the user. The same channel then
carries the finance reports (`hub/feature-finance-reports.md`), deposit alerts and deal alerts for watched list
items (`mcps/feature-deals.md`).

## What it is

- **Notification preferences:** every email type is on by default; the user turns types off on the Profile
  page or with the unsubscribe link in each email.
- **Weekly calorie report** (Monday) and **monthly calorie report** (1st of the month): intake against
  target, macros, weight trend against the goal projection, body measurements, and an outlook. Both can be
  previewed in the Hub.

## Goals and non-goals

- **Goal:** a report the user can act on in a minute: one verdict, three numbers, one chart, one outlook.
- **Goal:** a report is honest about missing data. It does not invent a deficit for days that were not
  logged, or show percentages from too few days.
- **Non-goal:** push or in-app notifications. Email is the only channel.
- **Non-goal:** sending at the user's local time. Reports go out at a fixed UTC time, which is good enough at
  the users' timezones. (why: simplicity, decided earlier)

## Decisions

- **Opt-out, not opt-in,** because the reports are the point of logging; nobody would discover them by
  ticking a box. A missing preference row means subscribed.
- **No data, no email.** A period with no meals logged sends nothing, so a lapsed user gets no empty report
  every week.
- **Monthly verdict has three tiers** (on track ≥60% of days, close 40–59%, over <40%). _Rejected:_ the
  first version's single 50% cut, which called a nearly good month "over".
- **Email HTML is built by TypeScript functions, with CSS inlined and charts as inline SVG.** No template
  engine; Gmail and Outlook render it.

## Rules

| ID   | Rule                                                                                                  | Why                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| R-01 | Deviation from target counts only logged days.                                                        | An unlogged day is unknown, not a 0 kcal day.                                |
| R-02 | Measurements in a report are as of the period's end, never newer.                                     | Resending or previewing an old week must show that week, not today's weight. |
| R-03 | Weight baseline falls back to the latest earlier weight when there is none on the period's first day. | Users weigh irregularly; a missing Monday should not hide the trend.         |
| R-04 | Sections with too little data say so instead of rendering (weight chart < 2 points, macros < 3 days). | A chart from one point or a split from one day misleads.                     |
| R-05 | Every email type has a key in one config and an unsubscribe link.                                     | A user must be able to stop any email without logging in.                    |
