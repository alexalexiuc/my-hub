# External API and API keys

| Status | in-progress                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------------ |
| Code   | `packages/shared/src/services/api-keys`, `packages/hub/src/lib/api/api-key-auth.ts`, `packages/hub/src/app/api/external` |

## Why

Some data comes from a machine, not from a person or Claude: bank messages parsed on the home server, a weight sent by
a phone shortcut. Going through Claude for a plain insert was slow, sometimes wrong, and used an AI run per payment.
Calories had its own key for this, but the login check in front of the Hub turned every such request away, and the key
was stored readable.

## What it is

The user makes a key on the Profile page, picks what it may do, and gives it to a script. The script sends data to its
own routes under `/api/external/`.

## Goals and non-goals

- **Goal:** a leaked key does as little harm as possible, and is easy to notice and stop.
- **Non-goal:** a general API. A route exists when a machine needs it.
- **Non-goal:** reading, changing or deleting data with a key. Claude has MCP for that.

## Decisions

- **One key system for the app, but one permission per key.** _Rejected:_ a key per feature (the calories way), which
  repeats the security code; one key for everything, where a leak opens everything.
- **Separate routes, not the web app's own with a key accepted too.** What a key can reach is then one folder to review.
- **Keys are stored hashed and shown once.** A lost key is replaced, not looked up.
- **Too many requests get a 429; going over the limit several minutes in a row blocks the key** until the user unblocks
  it. Only a request with the right key counts, so a stranger can't lock the user out. Wrong keys are slowed by address.
- **Limits are counted in memory,** because the Hub is one process. _Rejected:_ a table, a write per request for little.
- **Every added row says where it came from** (web app, Claude, key…), and the request log keeps which key was used, so
  what a leaked or broken script added can be found.

## Rules

| ID   | Rule                                                                                              | Why                                                                              |
| ---- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| R-01 | The login check skips `/api/external/` only, and every route there names the permission it needs. | Anything else in that folder would be open to the internet.                      |
| R-02 | Answers say only what happened to the sent data: no balances, names or lists.                     | A key can then not be used to look around.                                       |
| R-03 | Sending the same bank message again adds nothing.                                                 | Scripts retry after a timeout without knowing whether the first one got through. |
| R-04 | Requests that a caller can repeat without end (429, blocked key) are not all logged.              | A broken script would fill the log.                                              |
