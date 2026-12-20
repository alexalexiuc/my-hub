# @my-hub/notes

Core of the **Notes MCP** (`/api/notes/mcp`): a personal "remember this" index. Markdown files (one directory per user) are the
source of truth; Postgres (pgvector + pg_trgm + unaccent) is a disposable search index. Design and decisions:
[`docs/notes-mcp-spec.md`](../../docs/notes-mcp-spec.md). The MCP tools live in `packages/mcp-server/src/notes`.

```
src/markdown.ts   parse / serialize (byte-exact round trip), entry add / edit / remove
src/store.ts      per-user directory of .md files, write queue
src/db.ts         pool + schema (rebuilt automatically when model, dimension or schema version changes)
src/indexer.ts    file -> index rows, re-embeds only changed lines
src/search.ts     hybrid search: fts + trigram + vector legs, RRF fusion
src/resolve.ts    findExactNote: the note whose title or an alias equals the subject (remember does no fuzzy matching)
src/headers.ts    NoteHeader + header queries (browse, review queue)
src/service.ts    NotesRuntime / NotesService: search, read, remember, edit, delete, alias, recent, browse, reviewQueue,
                  merge, markReviewed, reindex
src/embeddings/   http (the embeddings service) and fake providers
src/cli.ts        notes-cli: reindex | purge
```

## API (`NotesService`, one per user)

| Method                                                                          | What it does                                                                                                                                                                       |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `remember(input)`                                                               | Appends to the note whose title or an alias equals `subject` (case/accents ignored), else creates a note with `reviewed: false`. `path` forces the target.                         |
| `search({ queries, category, limit })`                                          | Hybrid search (fts + trigram + vector, RRF). Up to 200 notes here; the `notes_search` tool caps at 20.                                                                             |
| `browse({ queries?, category?, tag?, updatedSince?, unreviewedOnly?, limit? })` | `NoteHeader`s (title, aliases, tags, entry count, first line, `reviewed`). With `queries`: ranked, with `score`/`matchedBy`; else ordered by category, title. Default 50, max 200. |
| `reviewQueue({ limit, suggestions })`                                           | Unreviewed notes, oldest first, each with `similar` existing notes (search by title + aliases), plus `remaining`.                                                                  |
| `merge(from, into)`                                                             | Moves entries, aliases (incl. `from`'s title), tags, free text and reference block into `into`, deletes `from`.                                                                    |
| `setReference(path, text \| null)`                                              | Sets, replaces or clears the note's `> [!reference]` block (text kept with the note but never indexed). `read` returns it as `reference`.                                          |
| `markReviewed(paths)`                                                           | Sets `reviewed: true` on 1-50 notes.                                                                                                                                               |
| `editEntry`, `deleteEntry`, `addAlias`, `recent`, `read`, `reindex`             | As named.                                                                                                                                                                          |

`reviewed` is a frontmatter key: `false` only when the value is `false`; absent means reviewed, so existing notes
never show up in the review queue.

## Run locally

You need a `notes` database in a Postgres with the `vector`, `pg_trgm` and `unaccent` extensions. In compose it lives
in the main Postgres instance (`db`, our `infra/postgres` image: `postgres:18-alpine` + pgvector); the one-shot
`db-init` service creates the `notes` role, database and extensions from `infra/postgres/init-notes-db.sql`.

```bash
# 1. Database, embeddings service and MCP server through compose (first model start downloads ~120 MB)
docker compose -f infra/docker-compose.local.yml up --build db db-init embeddings mcp     # needs the root .env (see .env.example)

# 2. Or run the server on the host against any pgvector Postgres
export NOTES_DATABASE_URL=postgres://notes:$NOTES_DB_PASSWORD@localhost:5433/notes   # the local compose `db`
export NOTES_ROOT=./data/notes EMBEDDINGS_PROVIDER=fake     # fake = no model download, no semantic search
pnpm --filter @my-hub/mcp-server dev
```

Without `NOTES_DATABASE_URL` the server still boots; the notes tools answer with a "not configured" error.

## Environment

| Variable              | Default                 | Meaning                                                                   |
| --------------------- | ----------------------- | ------------------------------------------------------------------------- |
| `NOTES_DATABASE_URL`  | -                       | Postgres with pgvector. Required for the notes tools.                     |
| `NOTES_ROOT`          | `./data/notes`          | One directory of Markdown files per user: `<NOTES_ROOT>/<userId>/`.       |
| `EMBEDDINGS_PROVIDER` | `http`                  | `http` (the embeddings service) or `fake` (tests only, no model).         |
| `EMBEDDINGS_URL`      | `http://127.0.0.1:3002` | Base URL of the embeddings service (`http://embeddings:3002` in compose). |

## Switching embedding providers

The index records the model and dimension; when they differ from the running provider it drops its tables and
re-embeds every file at startup. Files are never touched. The model name and dimensions are shared constants
(`EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` in `@my-hub/shared/constants`); the http provider refuses a service that
reports anything else. To try another model, change it in `packages/embeddings` and those constants.

## Model weights

The model runs in its own service: weights, pre-seeding and the `download-model` CLI are in
[`packages/embeddings/README.md`](../embeddings/README.md). `ready()` waits up to two minutes for that service to
report the model loaded.

## Reindex, purge

```bash
docker compose exec mcp node node_modules/@my-hub/notes/dist/cli.js reindex <userId>   # rebuild index from files
docker compose exec mcp node node_modules/@my-hub/notes/dist/cli.js purge <userId>     # delete notes + index rows
```

`<userId>` is the folder name under `NOTES_ROOT`. Files edited by hand (Obsidian, a restored backup) are indexed at startup
or by `reindex`.

Backup: the worker's daily `notes-backup` job uploads a tar.gz of `NOTES_ROOT` to S3. Restore by untarring into the
volume, then `reindex <userId>` (or restart: changed files are re-indexed at startup).

## Tests

```bash
pnpm --filter @my-hub/notes test:unit                                   # parser, slug, RRF (no DB)
NOTES_TEST_DATABASE_URL=postgres://user:pass@localhost/notes_test \
  pnpm --filter @my-hub/notes test:unit                                 # + integration tests (FakeProvider, real Postgres)
pnpm --filter @my-hub/mcp-server test:e2e                               # notes.e2e.ts needs a server with a notes backend
```

CI runs the integration tests against a `pgvector/pgvector:pg18` service container.

## Benchmarks

See [`packages/notes-bench`](../notes-bench/README.md).
