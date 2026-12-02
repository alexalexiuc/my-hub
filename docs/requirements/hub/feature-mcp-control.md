# MCP Control and connections

| Status | implemented                                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------- |
| Code   | `packages/hub/src/app/mcp-control`, `packages/mcp-server/src/plugins/oauth-verifier.ts`, `docs/mcp-oauth-flow.md` |

## Why

Claude reaches the user's data through long-lived OAuth connections, and each MCP sub-server is a separate
connector in Claude. The user needs one place to see and control that access: which domains Claude may use,
which connections exist, and what Claude has been doing with them. Without it, turning off a misbehaving
connector or revoking a lost device means editing the database.

## What it is

The `/mcp-control` page:

- **Servers:** each sub-server with its connector URL to paste into Claude, and an on/off switch for this
  user.
- **Connections:** the OAuth clients (normally Claude registering itself), when each was last used, and
  enable/disable/revoke.
- **Audit log:** the request log (see `platform/feature-api-request-logging.md`), filtered by server and date.

## Goals and non-goals

- **Goal:** cut Claude's access to one domain, or all of it, in one click and without a deploy.
- **Goal:** let the user see what Claude actually called.
- **Non-goal:** per-tool permissions or read-only scopes. A connection either has a sub-server or not: each
  person connects their own Claude to their own account, so there is no less-trusted client to restrict.

## Decisions

- **Claude registers its own client** (OAuth Dynamic Client Registration), so connecting needs no copied
  secrets; a client can also be created by hand for other MCP clients. The secret is shown once and stored
  hashed.
- **Each client signs its tokens with its own key, looked up on every call.** Deleting the client is the
  revocation: its tokens stop working at once, with no blocklist to keep.
- **The on/off switch is per user**, stored in the database, and checked on every MCP request (with a short
  cache), so it survives restarts and needs no deploy.
- **A disabled server answers as an invalid token**, not a maintenance message. (why: unknown — is a clearer
  "disabled in the Hub" message wanted? See open questions.)

## Rules

| ID   | Rule                                                                                    | Why                                                       |
| ---- | --------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| R-01 | A client secret is never stored or shown again after creation.                          | A database or log leak must not leak working credentials. |
| R-02 | Disabling a server or revoking a client takes effect within seconds, without a restart. | The point of the switch is stopping access now.           |
| R-03 | Only the user's own servers, connections and logs are shown.                            | Several invited users share the platform.                 |

## Open questions

- [ ] Should Claude get a clear "this server is disabled in the Hub" error instead of an auth failure?
