---
name: infra-deploy
description: |
  Use when touching deployment or runtime wiring — Dockerfiles, docker-bake.hcl, infra/docker-compose.*.yml,
  Traefik, GitHub Actions deploy/e2e workflows, env vars that Docker passes, staging/prod servers, server logs, DB
  backups, "why did deploy fail", "add an image/service".
metadata:
  scope: infra
  stage: implementation
---

# Infra and deploy

Prod runs on a home server behind a Cloudflare Tunnel (no open ports); deploys go through a signed webhook
(`deploy.yml`), not SSH. DNS: `infra/terraform/README.md`.

## Compose stacks (`infra/`)

| File                         | What                                                                                                       | Run as                                                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `docker-compose.traefik.yml` | Shared Traefik + external `proxy` network; started once, never stopped between deploys                     | `docker compose --project-name my-hub-traefik -f infra/docker-compose.traefik.yml up -d`                                 |
| `docker-compose.prod.yml`    | Prod: GHCR images (`ghcr.io/<owner>/…`), `migrate` service on start, `mcp.alexiuc.dev` / `hub.alexiuc.dev` | `pnpm start:prod` — **must** keep `--project-name my-hub` (owns the `my-hub_db_data` volume)                             |
| `docker-compose.staging.yml` | Staging: builds from source, `staging.*.alexiuc.dev`, own `db_staging_data` volume                         | `docker compose --project-name my-hub-staging --env-file .env.staging -f infra/docker-compose.staging.yml up -d --build` |
| `docker-compose.local.yml`   | Standalone local stack, no Traefik, ports 3000/3001, DB on the host (`host.docker.internal`)               | `pnpm start:local`                                                                                                       |

There is no hosted staging server: E2E CI runs the staging stack inside the GitHub runner per PR
(`docker-compose.staging.yml` + `docker-compose.ci.yml`).

## Images

- `docker-bake.hcl` is how CI builds every image (`prod` group in `deploy.yml`, `staging` group in `e2e.yml`).
  New image = new bake target. Local single image: `docker buildx bake --load hub`.
- Keep the service Dockerfiles (`hub`, `mcp-server`, `worker`, `e2e`) **byte-identical from `FROM` through
  `RUN pnpm --filter @my-hub/shared build`** so BuildKit runs install + shared build once for all images.
  Image-specific steps (hub's placeholder `ENV` block) go after it.
- Exception: `packages/embeddings/Dockerfile` is Debian (onnxruntime-node needs glibc) and builds its own prefix.
  Keep the model and onnxruntime out of every other image: notes reaches the model only over HTTP
  (`embeddings` service, internal network, no published port).
- Hub build-time placeholders: every required hub env var needs an `ENV` placeholder before the hub build step;
  real values come from compose env files at runtime. Reproduce the Docker build's env locally with
  `pnpm ui:sandbox --prod --skip-seed` (same placeholder approach).

## Postgres image

`db` runs our own `infra/postgres` image (`postgres:18-alpine` + pgvector, bake target `postgres`), never the Debian
pgvector image: that would change collation on the existing data directory. The one-shot `db-init` service runs
`infra/postgres/init-notes-db.sql` (idempotent) to create the `notes` role, database and extensions; `mcp` points
`NOTES_DATABASE_URL` at `db:5432/notes`.

## Env vars

New runtime variable → package `src/config/env.ts` getter, the package `.env.example`, the root `.env.example` if
compose passes it, and the compose files / workflow `env:` blocks that need it.

## Operating

- Logs: `pnpm logs:server` / `logs:server:prod` (`infra/scripts/server-compose-logs.mjs`, SSH host from `VPS_HOST`).
- Worker jobs handle DB backups, log cleanup and Docker log archiving to S3 (`packages/worker/src/db-backup.ts`,
  `docker-log-backup.ts`, `db-log-cleanup.ts`).
- Migrations run via the prod `migrate` service on deploy: a destructive generated migration ships with the next
  merge to `main` — call it out in the PR.
