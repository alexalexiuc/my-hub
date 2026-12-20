# Shared services layer

| Status | implemented                                                          |
| ------ | -------------------------------------------------------------------- |
| Code   | `packages/shared/src/services/<domain>`, `packages/shared/src/utils` |

## Why

The same data is reached three ways: Claude through the MCP server, the user through the Hub, and scheduled
jobs through the worker. With queries written per package, the copies duplicate each other and a schema or
rule change has to be made in several places, or the Hub and Claude start giving different answers about the
same data.

## What it is

Every database read and write, and every rule about domain data, is a typed function in
`@my-hub/shared/services`. Pure calculations live in `@my-hub/shared/utils`. The MCP server, the Hub and the
worker are thin adapters over them.

## Goals and non-goals

- **Goal:** one answer per question. A number shown in the Hub, in an email and in a Claude reply comes from
  the same function.
- **Goal:** a schema change touches one package.
- **Non-goal:** a separate data service. The layer is a library compiled into each app, which talks to
  Postgres directly.

## Decisions

- **User mistakes are errors thrown by the service** (`UserInputError`); the Hub turns them into a 400 and MCP
  into a tool error. A rule is checked once, and Claude and the Hub get the same message. _Rejected:_
  validating in each route or tool.
- **Missing exchange rates are fetched on demand and stored**, then cached in memory. A historical rate never
  changes, so a stored one is good forever and the rates table never needs pre-filling.

## Rules

| ID   | Rule                                                                   | Why                                                                                  |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| R-01 | No package other than `shared` imports `db` or writes Drizzle queries. | Otherwise the Hub, MCP and worker drift apart again, which is why this layer exists. |
| R-02 | Finance money and rates are `numeric`; other decimals are `real`.      | Money must add up to the cent across many transactions; other decimals need not.     |
| R-03 | Every table a user owns has a `deleteAllUser*` service.                | "Delete all my data" must delete everything (see `hub/feature-user-settings.md`).    |
