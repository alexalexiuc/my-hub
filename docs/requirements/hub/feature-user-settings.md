# Accounts and profile

| Status | implemented                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/hub/src/app/profile`, `packages/hub/src/app/auth`, `packages/hub/src/app/invites`, `packages/shared/src/services/{users,invites}` |

## Why

The platform is personal, but family and friends use it too (shared trips, their own calories and
finances). They need their own accounts and data, without the platform turning into a public sign-up
service. Because it holds health and money data, each user must also be able to take their data out of it
completely.

## What it is

- **Sign-in** with Google or email and password. **Registration needs an invite link** (or an email on the
  `ALLOWED_EMAILS` list), and email sign-ups verify their address.
- **Invites page:** the user creates invite links and sees who used them.
- **Profile page:** name, country and timezone; appearance; email notifications; delete data per feature or
  all of it; sign out.

## Goals and non-goals

- **Goal:** the owner decides who gets in.
- **Goal:** a user can delete everything the platform holds about them.
- **Non-goal:** open self-registration, roles or an admin console. Every user sees only their own data; the
  owner has no extra powers in the UI. The group is small, and the database is there when something needs
  checking.

## Decisions

- **Invite links instead of open registration**, so access spreads only by the owner's (or a user's) choice.
- **Timezone is a profile setting, and "today" is the user's today.** Calorie days, menu weeks and reports are
  judged by the user's timezone, not the server's or the browser's, so a meal logged late at night from
  Claude lands on the right day.
- **Deletion is per feature** as well as all-at-once, so a user can reset one area (say, calories) and keep
  the rest.

## Rules

| ID   | Rule                                                                                                                                                       | Why                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| R-01 | "Delete all my data" removes every row the user owns in every feature, including OAuth clients and request logs; rows shared by others only lose the user. | It is the user's guarantee that nothing stays behind. |
| R-02 | Deletion needs an explicit confirm step and reports what was removed.                                                                                      | It cannot be undone.                                  |
| R-03 | Registration without a valid invite or allow-listed email is refused.                                                                                      | The platform is not public.                           |

## Open questions

- [ ] Should there be a "delete account" that also removes the user row itself?
