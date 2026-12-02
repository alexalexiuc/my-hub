# Feature specs

One file per feature, `feature-<name>.md`, in:

- `mcps/`: features driven mainly through an MCP sub-server (Claude).
- `hub/`: features driven mainly through the Hub web app.
- `platform/`: cross-cutting capabilities (logging, shared services, auth).

Start a new one from [`_template.md`](_template.md).

## What a spec is for

A spec holds what the code cannot tell you:

- **Why** the feature exists: the problem it solves for the user.
- **Non-goals**: what it deliberately does not do, so nobody "completes" it in a rejected direction.
- **Decisions** and the alternatives that were rejected, so they are not re-litigated without new evidence.
- **Rules**: behaviour a change must not break, each with its reason.

It does not describe the implementation. Tool lists, routes, components, columns and file paths live in the
code (`pnpm --filter @my-hub/mcp-server list-tools`, `pnpm inventory`), and a copy in prose goes stale.
Tests, not a checklist here, prove the behaviour.

## Keeping it current

Update a spec when a change adds, reverses or explains a decision or rule. Do not update it for every new
endpoint, field or component. Rule IDs (`R-01`, …) are stable and may be cited from code comments and tests;
never reuse or renumber one. A retired rule stays in the table, struck through, with the reason.

| Status        | Meaning                                        |
| ------------- | ---------------------------------------------- |
| `draft`       | Idea captured, nothing built                   |
| `in-progress` | Partly built or being reworked                 |
| `implemented` | Live in production (may still evolve)          |
| `removed`     | Code deleted; the why is kept for a later redo |
