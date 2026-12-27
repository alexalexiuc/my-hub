# Platform Requirements — Self-Hosted Personal MCP Platform

## Why

A personal hub where Claude does the routine work: logging meals from a photo, spending from a receipt,
trips from a confirmation, and answering questions over all of it. Off-the-shelf apps were tried for each
area; none let an AI read and write the data. Building it means each feature works the way it is needed,
and it is cheap to run (a home server, no hosting bill). It is
used by family and friends, and built by the owner and a friend.

## Context

The platform is a self-hosted personal MCP hub running on a home server with Docker Compose,
reached through a Cloudflare Tunnel.
The original Cloudflare Workers + Google Sheets MVP has been fully migrated to this platform.

MCP sub-servers currently available:

- **Calorie Tracker** — meal logging, nutritional summaries, user profiles, body measurements
- **Travel** — trip planning, reservation capture, checklist preparation, companions, and document links
- **Finances** — accounts, transactions, budgets, monthly plans, net worth, and portfolios
- **Vacation** — Moldovan leave pay per day, best leave windows, and leave balance by rule-set bucket
- **Notes** — a personal "remember this" index of small practical facts (vendors, products, prices, verdicts): Markdown files on a volume (backed up daily to S3), hybrid full-text / trigram / vector search (`docs/requirements/mcps/feature-notes.md`)
- **Products Manager** _(planned)_ — home inventory, shopping lists, product catalog

The former **Todo** and **Apiary** sub-servers were proofs of concept and have been removed, including their
database tables. The Apiary requirements are kept in `docs/requirements/mcps/feature-apiary-management.md` for a
possible future rewrite.

**Platform repo:** https://github.com/alexalexiuc/my-hub

---

## Target Architecture

### Infrastructure: home server

A single Linux machine at home managing all services via Docker Compose (Hetzner CPX22 VPS until
2026-12-03). No ports are open: Cloudflare Tunnel carries `hub` and `mcp`, TLS terminates at Cloudflare.

**Staging:** no hosted staging. E2E CI runs the staging stack (`docker-compose.staging.yml`) inside the
GitHub runner for each PR.

---

### Services (all Docker containers)

| Service      | Technology            | Role                                                                |
| ------------ | --------------------- | ------------------------------------------------------------------- |
| `db`         | PostgreSQL 18         | Primary datastore replacing Google Sheets                           |
| `mcp`        | Node.js / Fastify     | MCP server(s) — calories, travel, finances, future                  |
| `embeddings` | Node.js / onnxruntime | Notes embedding model behind an internal HTTP API (no public route) |
| `hub`        | Next.js               | Admin panel / personal cabinet                                      |
| `proxy`      | Traefik               | TLS termination, routing, static assets                             |

---

### Database

**Choice: PostgreSQL 18**

- Familiar, battle-tested, excellent TypeScript support
- Relational model is a natural fit for structured calorie/travel/finance data
- Official Docker image, easy pg_dump backups
- **ORM: Drizzle** — lightweight, type-safe, schema-as-code, great DX for TypeScript
- Migration tooling: Drizzle Kit (generate + apply migrations)

**Key tables (current):**

| Table                     | Purpose                                                                                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                   | Platform accounts (Google OAuth, provisioned on first Hub login)                                                                                                                        |
| `oauth_clients`           | OAuth 2.1 credentials for MCP clients                                                                                                                                                   |
| `mcp_servers`             | Per-user enable/disable flags for each MCP sub-server                                                                                                                                   |
| `calorie_profiles`        | Dietary profile: age, sex, activity level, calorie goal override                                                                                                                        |
| `meal_logs`               | Time-stamped meal entries with kcal and macros                                                                                                                                          |
| `body_measurements`       | Time-series body measurements (weight, height, waist, etc.) per user; metadata comes from shared constants                                                                              |
| `trips` + `trip_*`        | Travel domain tables for reservations, places, checklist, companions, and documents                                                                                                     |
| `vacation_*`              | Vacation planner: profile, leave-law rule sets, tax regimes, monthly salaries, holidays, leave periods                                                                                  |
| _(deals: not in this DB)_ | Supermarket deals are read-only Markdown + `index.json` from a folder mounted into the mcp-server, hub and worker (`DEALS_DIR`), written by a gatherer outside this repo                |
| _(notes: not in this DB)_ | The notes server keeps Markdown files on a volume and a disposable search index in its own `notes` database in the main (pgvector-enabled) Postgres instance, not in the Drizzle schema |
| `api_request_logs`        | HTTP request/response audit log (`service`=app, `server`=MCP sub-server) with trigram-indexed error field                                                                               |

---

### MCP Server Layer (Fastify)

- Replace Cloudflare Worker HTTP layer with a Fastify app
- Expose MCP over stateless Streamable HTTP, protocol `2026-07-28` as the main protocol (`fastify-mcp-server` 1.x on MCP TypeScript SDK v2, `@modelcontextprotocol/server`). No sessions: the SDK builds a fresh `McpServer` per HTTP request, so tool definitions and their JSON Schemas are prebuilt once at module load (`defineTool`). 2025-era clients (claude.ai artifact pages) are served statelessly through the SDK `legacy: 'stateless'` fallback, since the plugin always rejects them.
- MCP endpoints validate the `Host` header against `MCP_ALLOWED_HOSTS` (and browser `Origin` against `MCP_ALLOWED_ORIGINS`)
- Endpoint pattern: `/api/<domain>/mcp` (for example: `/api/calories/mcp`, `/api/travel/mcp`, `/api/finances/mcp`, `/api/vacation/mcp`, `/api/notes/mcp`, `/api/deals/mcp`)
- OAuth 2.0 stays — adapt existing implementation from `src/http/`
- Each MCP sub-server remains its own module (calories, travel, finances, vacation, notes, deals, ...)
- Future MCPs are added as new modules without touching infrastructure

---

### Admin Panel (Next.js)

Personal cabinet with the following sections:

- **Main Dashboard** (`/`) — overview: today's calorie stats, quick links to feature dashboards and admin tools
- **Calories Dashboard** (`/calories`) — calorie profile, today's meals (add/delete), body measurements (log/delete)
- **Profile** (`/profile`) — display name, account info, per-feature data deletion, sign out
- **OAuth Clients** — create/revoke OAuth credentials for MCP clients
- **MCP Control** — enable/disable individual MCP servers per user
- **Data Explorer** — query and edit records (meals, profiles, trips)
  - Initially: raw table views with basic CRUD
  - Later: domain-specific views (calorie charts, etc.)

Auth: Google OAuth via NextAuth.js (single-user / small invite group). Users are automatically provisioned in the `users` table on first sign-in.
Protected Hub API routes in `packages/hub/src/app/api/**` use a shared auth route-wrapper that resolves the DB user from NextAuth session context (short-lived in-process cache for lookup efficiency).

Scripts and phones call `/api/external/**` with an API key (made on the Profile page, one permission each) instead of a session; see `docs/requirements/platform/feature-external-api.md`.

---

### Reverse Proxy (Traefik)

Traefik handles all ingress:

- Auto-discovers containers via Docker labels (zero manual config per service)
- Built-in Let's Encrypt / ACME for automatic TLS
- Dashboard for routing visibility

**Routing (`alexiuc.dev`):**

| Host                      | Target                 |
| ------------------------- | ---------------------- |
| `alexiuc.dev`             | Next.js (CV / landing) |
| `hub.alexiuc.dev`         | Next.js HUB Dashboard  |
| `mcp.alexiuc.dev`         | Fastify MCP server(s)  |
| `staging.hub.alexiuc.dev` | Staging Hub Dashboard  |
| `staging.mcp.alexiuc.dev` | Staging MCP server(s)  |

---

## Repository Strategy

**Decision needed** — see Open Questions.

**Preferred option: Monorepo** (restructure current repo)

```
/
├── packages/
│   ├── mcp-server/          # Fastify app + all MCP sub-servers
│   ├── hub/                 # Next.js admin panel
│   └── shared/              # Types, auth utils, DB schema (Drizzle)
├── infra/
│   ├── docker-compose.yml
│   ├── docker-compose.staging.yml
│   ├── nginx/ or traefik/   # Proxy config
│   └── terraform/           # Cloudflare DNS
├── .github/
│   └── workflows/           # CI + deployment pipelines
└── PLATFORM_REQUIREMENTS.md
```

npm workspaces (or pnpm workspaces) manage inter-package dependencies.

---

## Environments

| Environment | Purpose          | Hosting                          |
| ----------- | ---------------- | -------------------------------- |
| local       | Development      | Docker Compose local             |
| staging     | E2E tests per PR | Inside the GitHub Actions runner |
| production  | Live use         | Home server, Cloudflare Tunnel   |

---

## Deployment

**GitHub Actions** for automated CI/CD:

- `ci.yml` (PRs and pushes to `main`/`staging`) → one parallel `turbo run typecheck lint test:unit`
  with the Turborepo cache persisted between runs, plus the palette drift check. PRs add `--affected`
  (only packages changed vs the base branch); pushes run everything.
- `e2e.yml` (PRs to `main`) → a `changes` job skips everything below when the PR only touches `docs/**`,
  `.claude/**` or `*.md` (the skipped `E2EExpected` still counts as passing); otherwise build and push `staging-latest` images, start the staging stack in
  the runner, run both E2E suites, tear the stack down. E2E jobs never interleave on the one staging
  stack; GitHub keeps only one waiting job, so a job superseded in the queue must be re-run.
- `deploy.yml` (push to `main`) → build and push `latest` images, then a signed webhook (through the
  tunnel) makes the server run `docker compose pull && up`. Deploys are serialised.

Images are built with `docker buildx bake` from `docker-bake.hcl`: all targets build in parallel
in one BuildKit session, the identical install + shared-build prefix of the service Dockerfiles
runs once, and each image has its own GitHub Actions cache scope.

Manual fallback: run the same `docker compose` commands on the server (see `CLAUDE.md` → `infra`).

**Image registry:** GitHub Container Registry (GHCR) — free for public repos.

**Secrets management:**

- GitHub Secrets for CI/CD secrets (DB passwords, SSH keys, etc.)
- `.env` file on server for runtime secrets (not committed — gitignored)
- Terraform `terraform.tfvars` file for infra secrets (gitignored or private repo)

---

## Infrastructure as Code

**Terraform** for Cloudflare DNS (`infra/terraform/`):

- Proxied CNAMEs for `hub` and `mcp` to the tunnel
- Terraform state: local file
- `terraform.tfvars` with actual values: gitignored locally, stored separately

---

## Security

- All traffic over HTTPS (TLS at Cloudflare, Cloudflare Tunnel to Traefik)
- MCP endpoints protected by existing OAuth 2.0
- Admin panel protected by session auth (NextAuth.js or custom JWT)
- PostgreSQL not exposed outside Docker network
- No inbound ports open to the internet; SSH only from the LAN or a private VPN, key-only

---

## Backup

- Daily `pg_dump` → compressed → upload to AWS S3 (worker job)
- Retain last 14 daily backups
- Cron job inside `db` container or a dedicated `backup` container

---

## Domain

**`alexiuc.dev`** ✅ — registered on Cloudflare Registrar (~€12/year).

| Subdomain          | Purpose                 |
| ------------------ | ----------------------- |
| `alex.alexiuc.dev` | Personal CV / portfolio |
| `hub.alexiuc.dev`  | Next.js HUB panel       |
| `mcp.alexiuc.dev`  | Fastify MCP server(s)   |

DNS managed via Cloudflare — subdomains are free, TLS at Cloudflare.

---

## Cost Estimate (Monthly)

| Item                 | Cost             |
| -------------------- | ---------------- |
| Home server (prod)   | electricity only |
| AWS S3 backups       | ~€1/month        |
| Domain `alexiuc.dev` | ~€1/month        |
| GitHub Actions       | Free (public)    |
| **Total**            | **~€2/month**    |

---

## Data Migration

The one-time migration from Google Sheets → PostgreSQL is complete. The Cloudflare Worker
implementation has been decommissioned. All data now lives in PostgreSQL on the home server.

---

## Decisions Log

| #   | Topic                      | Decision                                          |
| --- | -------------------------- | ------------------------------------------------- |
| 1   | Monorepo vs separate repos | Monorepo ✅                                       |
| 2   | Infra config location      | Public in this repo, secrets gitignored ✅        |
| 3   | Deployment trigger         | GitHub Actions ✅                                 |
| 4   | Staging environment        | In the CI runner per PR, no hosted staging ✅     |
| 5   | Database                   | PostgreSQL + Drizzle ORM ✅                       |
| 6   | Cost ceiling               | ~€9/month (minimal), ~€10/month (with backups) ✅ |
| 7   | Domain                     | `alexiuc.dev` ✅ registered on Cloudflare         |

---

## Planned MCP Servers

### Products Manager _(next)_

AI-assisted home inventory and shopping list management.

**Core concepts:**

| Concept             | Description                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Product catalog** | Known products: name, category, unit, preferred brand, usual store, default buy quantity, minimum stock level |
| **Home inventory**  | What is currently at home: product, quantity, location (fridge/pantry/freezer), expiry date                   |
| **Shopping list**   | Items to buy: product, quantity needed, priority, status (pending/bought)                                     |

**MCP Tools (proposed):**

_Inventory:_

- `products_inventory_get` — list all items at home, optionally filtered by category/location
- `products_inventory_update` — add or update stock (e.g. "I bought 2 bottles of olive oil")
- `products_inventory_consume` — reduce stock (e.g. "used the last of the pasta")
- `products_inventory_get_low_stock` — list items below their minimum stock level

_Shopping list:_

- `products_shopping_list_get` — get current shopping list
- `products_shopping_list_add` — add item to shopping list
- `products_shopping_list_mark_bought` — mark item as bought (optionally updates inventory)
- `products_shopping_list_clear` — clear bought items from list
- `products_shopping_suggest` — AI-callable: suggest what to buy based on low stock + shopping list

_Catalog:_

- `products_catalog_add` — add a new product to the catalog
- `products_catalog_get` — look up a product's details
- `products_catalog_list` — list all known products (filterable by category)
- `products_catalog_update` — update product details (min stock, preferred brand, etc.)

**DB Schema (PostgreSQL):**

```
products_catalog (id, name, category, unit, preferred_brand, usual_store, min_stock_qty, default_buy_qty, notes)
products_inventory (id, product_id FK, quantity, location, expiry_date, updated_at)
products_shopping_list (id, product_id FK, quantity, priority, notes, status, added_at, bought_at)
```

**Key AI interaction flows:**

- "What do I need to buy?" → `products_inventory_get_low_stock` + `products_shopping_list_get`
- "I went shopping, I bought X, Y, Z" → `products_shopping_list_mark_bought` per item → inventory updated
- "Do I have enough olive oil for this week?" → `products_inventory_get` for olive oil
- "Add pasta to my shopping list" → `products_shopping_list_add`
- "Generate a shopping list for me" → `products_shopping_suggest` based on low stock

**Admin panel view (future):**

- Inventory table with inline quantity editing
- Shopping list with check-off UI
- Product catalog management

---

## Future Considerations (Out of Scope for Now)

- Nicer domain-specific views (calorie charts/graphs)
- Multiple user accounts (currently single user / small invite group)
- Mobile-friendly admin panel
- Notification system (e.g., low stock alerts)
- Barcode scanning integration for inventory updates (mobile)
