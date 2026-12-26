# my-hub

A self-hosted personal MCP (Model Context Protocol) hub that gives Claude AI agents access to your personal data — calorie tracking, travel plans, finances, and more — through a secure OAuth 2.1 layer.

## What it does

**my-hub** runs several MCP servers behind a single authenticated endpoint, including:

- **Calories** — log meals, track macros, set weight goals, record body measurements, and get AI-driven progress analysis over rolling 7 or 30-day windows
- **Travel** — plan trips, bookings, places, checklists and companions
- **Finances** — accounts, transactions, budgets, net worth and portfolios
- **Shopping & Deals MD** — shopping and chores lists (personal or shared with family) plus current supermarket catalogue promotions in Moldova (Kaufland, Linella, Local, Metro, Nr1, Bonus, Alcomarket, Zolușca, Casa Curată)

Claude (or any MCP-compatible client) connects to the hub, authenticates via OAuth 2.1 + PKCE, and can then call tools and read resources to answer questions like _"how are my calories this week?"_ or _"add milk to my shopping list"_.

A **Next.js dashboard** (`hub`) lets you view and manage all your data in one place: meal history with charts, weight trends, OAuth clients, invite tokens, and MCP request logs.

## Packages

| Package               | Purpose                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `packages/mcp-server` | Fastify HTTP server — MCP transport, OAuth endpoints, tool & resource registration             |
| `packages/hub`        | Next.js admin dashboard — data UI, OAuth client management, request monitoring                 |
| `packages/shared`     | Drizzle ORM schema, service layer, shared types — the single source of truth for all DB access |
| `packages/e2e`        | Playwright end-to-end tests                                                                    |

## Tech stack

- **Runtime**: Node.js 26+, TypeScript (ESM, strict)
- **MCP**: protocol `2026-07-28` (stateless Streamable HTTP) via `fastify-mcp-server` 1.x and `@modelcontextprotocol/server` 2.x
- **API server**: Fastify
- **Frontend**: Next.js 16 App Router, React 19, Tailwind CSS 4, Recharts
- **Database**: PostgreSQL 18, Drizzle ORM
- **Auth**: OAuth 2.1 + PKCE, NextAuth.js (Google OAuth for the dashboard)
- **Build**: Turbo, tsup, pnpm workspaces
- **Testing**: Vitest (unit), Playwright (e2e)
- **Infra**: Docker Compose, Traefik (reverse proxy + TLS)

## Quick start

### Prerequisites

- Node.js 26+, pnpm 9+
- Docker & Docker Compose (for the database)
- A PostgreSQL 18 instance **or** use the local Compose stack

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Fill in the required values — see comments in .env.example
```

Key variables:

| Variable                    | Description                                    |
| --------------------------- | ---------------------------------------------- |
| `DATABASE_URL`              | PostgreSQL connection string                   |
| `MCP_SERVER_PORT`           | Port for the MCP/Fastify server (default 3001) |
| `HUB_PORT`                  | Port for the Next.js dashboard (default 3000)  |
| `NEXTAUTH_SECRET`           | Random secret for NextAuth session signing     |
| `GOOGLE_CLIENT_ID / SECRET` | Google OAuth credentials for dashboard login   |
| `MCP_JWT_SECRET`            | Secret for signing MCP session tokens          |
| `ENCRYPTION_KEY`            | Key for encrypting stored OAuth tokens         |

### 3. Run database migrations

```bash
pnpm db:migrate
```

### 4. Start in development mode

```bash
pnpm dev
```

This starts both the MCP server (`:3001`) and the hub dashboard (`:3000`) in watch mode via Turbo.

## MCP servers

### Calories (`/api/calories/mcp`)

#### Resources

| URI                         | Description                                                                                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `calories://profile`        | TDEE, calorie targets (goal/min/max), and latest body measurements — same payload as `calories_get_profile`, for clients that support resources |
| `calories://today`          | All meals logged today with macro totals and progress vs target                                                                                 |
| `calories://history-7days`  | Rolling 7-day summary — per-day calories & macros, weight logs, period averages                                                                 |
| `calories://history-30days` | Same structure as `history-7days` but covering the last 30 days                                                                                 |

#### Tools

| Tool                             | Description                                                     |
| -------------------------------- | --------------------------------------------------------------- |
| `calories_log_meal`              | Log a meal; supports multi-item entries in one call             |
| `calories_get_meals`             | Retrieve individual meal entries (with `meal_id`s for deletion) |
| `calories_update_meal`           | Correct a logged meal's numbers, description, type or time      |
| `calories_delete_meal`           | Delete a meal by `meal_id`                                      |
| `calories_get_profile`           | Read the profile, calculated targets, and latest measurements   |
| `calories_update_profile`        | Set demographics, activity level, and weight goal               |
| `calories_set_day`               | Mark one date as a gym day or not, over the weekly schedule     |
| `calories_get_daily_summary`     | Full calorie/macro breakdown for a specific date                |
| `calories_get_history`           | Calorie and weight history for a custom date range              |
| `calories_log_measurement`       | Log a body measurement (weight, waist, etc.)                    |
| `calories_get_measurements`      | Retrieve measurement entries by type and/or date range          |
| `calories_get_measurement_types` | List available measurement types with units                     |
| `calories_delete_measurement`    | Delete a measurement entry by ID                                |

### Shopping & Deals MD (`/api/deals/mcp`)

Shopping and chores lists, plus read-only supermarket catalogue promotions in Moldova, gathered outside this repo and
mounted into the mcp container (`DEALS_DIR`). The server sends MCP `instructions`, so Claude adds to the lists and
checks deals whenever the user plans grocery shopping or makes a shopping, menu or party list, even when the client
defers the tools.

| Tool                         | Description                                                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `grocery_deals_get_overview` | Data freshness, product group ids, which shops have offers in which group, catalogues valid today with links, and each shop's expected next catalogue (estimate) |
| `grocery_deals_get_offers`   | Markdown offer tables for chosen product groups, optionally limited to shops; `neededBy` (YYYY-MM-DD) leaves out offers not valid on the shopping day            |
| `perks_get_discounts`        | Card / membership discounts (partner % and campaigns) of the programs the user follows; `query` searches place, category, area                                   |
| `perks_manage_programs`      | List every discount program the export has (e.g. each Moldindconbank card type); follow / unfollow the ones the user belongs to                                  |
| `shopping_list_get`          | The user's lists (description, default, members) and open items in shop-aisle order                                                                              |
| `shopping_list_add`          | Add items to a named list or the default list; the same open item is updated, not duplicated; `dealTerms` (catalogue words) turn on deal alerts by email         |
| `shopping_list_update_items` | Check off (bought / done), uncheck, remove or move items; watch / unwatch them for deals                                                                         |
| `shopping_list_manage`       | Create, update, delete lists; set the default; share with / unshare a my-hub user; leave; clear checked items                                                    |

## Connecting Claude to your hub

1. In the dashboard, go to **OAuth Clients** and register a new client for Claude.ai
2. In [Claude.ai settings](https://claude.ai), add an MCP server pointing to `https://your-domain/api/calories/mcp` (or `/api/travel/mcp`, `/api/finances/mcp`)
3. Authorise via the OAuth flow — Claude will then have access to your tools and resources

## Deployment

The `infra/` directory contains Docker Compose files for each environment:

```bash
# Local — direct ports, no Traefik
pnpm start:local

# Production — pulls images from GHCR, Traefik for TLS + routing
pnpm start:prod
```

Services:

| Service | Image             | Default port    |
| ------- | ----------------- | --------------- |
| `db`    | `postgres:18`     | 5432 (internal) |
| `mcp`   | Node.js / Fastify | 3001            |
| `hub`   | Next.js           | 3000            |
| `proxy` | Traefik           | 80 / 443        |

See [`infra/terraform/README.md`](infra/terraform/README.md) for DNS and [`docs/mcp-oauth-flow.md`](docs/mcp-oauth-flow.md) for the full OAuth 2.1 + PKCE flow.

## Development

```bash
pnpm build        # Build all packages
pnpm typecheck    # TypeScript type-check
pnpm lint         # ESLint
pnpm lint:fix     # ESLint with auto-fix
pnpm format       # Prettier
pnpm test         # Vitest unit tests
pnpm test:e2e     # Playwright e2e tests
pnpm db:generate  # Generate Drizzle migrations from schema changes
pnpm db:migrate   # Apply pending migrations
pnpm db:studio    # Open Drizzle Studio
```

**Change order** when modifying across packages:

1. `packages/shared` — schema, services, types first
2. `packages/mcp-server` — tools and resources
3. `packages/hub` — UI pages
4. `infra/` — Docker / Traefik config

## License

MIT
