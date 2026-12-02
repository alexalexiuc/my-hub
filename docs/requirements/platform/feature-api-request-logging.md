# API request logging

| Status | implemented                                                                                  |
| ------ | -------------------------------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/logs`, `packages/mcp-server/src/plugins/mcp-request-logger.ts` |

## Why

Most traffic comes from Claude, not from a browser, so when something goes wrong there is no UI to look at:
the only way to see what Claude sent, what the tool answered and why it failed is a record of the exchange.
The log answers "what did Claude actually call, and what did it get back?" and lets the owner see which
connections are in use.

## What it is

One row per Hub API request or MCP exchange in Postgres: who (user, OAuth client), what (method, path, tool
name), outcome (status, duration, error) and, optionally, the payloads. The Hub shows it in the Audit Log on
the MCP Control page.

## Goals and non-goals

- **Goal:** reconstruct a failed or surprising Claude conversation from the server side.
- **Goal:** never store a credential.
- **Non-goal:** metrics or analytics. Counts and latency charts can come from this table, but it is not
  shaped or retained for long-term trends.
- **Non-goal:** logging internet noise. Scanner and bot probes to unknown paths are dropped.

## Decisions

- **Postgres, not a log service.** It is already running and backed up, and the Hub can query it directly.
- **One row per MCP exchange.** MCP Streamable HTTP is stateless (one JSON-RPC message per request), so a row
  maps to exactly one tool call or read, and a tool call's path is `{endpoint}#{toolName}`. A tool result with
  `isError` is stored as status 422, a JSON-RPC error as 400, so failures can be filtered by status.
- **Payloads are switchable** (`LOG_PAYLOADS`, `PRINT_PAYLOADS`) and never stored for protocol boilerplate
  (`initialize`, `tools/list`, …), which is most of the traffic and tells nothing.

## Rules

| ID   | Rule                                                                                                      | Why                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| R-01 | Auth headers, cookies, API keys, OAuth secrets, codes and tokens are redacted before storing or printing. | The log is readable from the Hub and backed up; a leaked token is a leaked account. |
| R-02 | Rows are kept for a bounded time: the worker deletes rows older than 3 months, monthly.                   | Payloads hold personal data (meals, money); old ones have no debugging value.       |
