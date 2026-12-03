import pg from 'pg';
import { logger } from '@my-hub/shared/utils';

export type Db = pg.Pool;

/** Bumped when the table layout changes. The index is disposable, so a mismatch rebuilds it from the files. */
const SCHEMA_VERSION = 7;

export interface DbOptions {
  connectionString: string;
  /** Isolated schema (benchmarks). Extensions stay in `public`. */
  schema?: string;
  max?: number;
}

/** Opens a connection pool. With `schema`, creates it and puts it first on the search path. */
export async function createDb({ connectionString, schema, max = 8 }: DbOptions): Promise<Db> {
  if (schema) {
    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`Invalid schema name "${schema}"`);
    const admin = new pg.Pool({ connectionString, max: 1 });
    await admin.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await admin.end();
  }
  // Session-level trigram thresholds so `<%` / `%` can use the GIN indexes with typo-tolerant cut-offs.
  const options = [
    '-c pg_trgm.word_similarity_threshold=0.4',
    '-c pg_trgm.similarity_threshold=0.25',
    ...(schema ? [`-c search_path=${schema},public`] : []),
  ].join(' ');
  const pool = new pg.Pool({ connectionString, max, options });
  pool.on('error', err => logger.warn(`[notes] idle pg client error: ${err.message}`));
  return pool;
}

/** Formats a vector for a `$n::vector` parameter. */
export function toVectorLiteral(v: number[]): string {
  return `[${v.join(',')}]`;
}

/**
 * Creates extensions and tables, or rebuilds them (dropping all index rows) when the embedding model, its
 * dimension or the schema version changed. Returns true when the tables were (re)created empty.
 */
export async function ensureSchema(db: Db, embedding: { model: string; dimensions: number }): Promise<boolean> {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727001)');
    // Pinned to public: unpinned, they land in the first search_path schema, which an isolated bench schema
    // would then hide from other schemas and drop on cleanup (DROP SCHEMA ... CASCADE).
    await client.query('CREATE EXTENSION IF NOT EXISTS vector SCHEMA public');
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public');
    await client.query('CREATE EXTENSION IF NOT EXISTS unaccent SCHEMA public');
    await client.query(`
      CREATE TABLE IF NOT EXISTS notes_meta (key text PRIMARY KEY, value text NOT NULL)`);

    const meta = new Map<string, string>(
      (await client.query<{ key: string; value: string }>('SELECT key, value FROM notes_meta')).rows.map(r => [
        r.key,
        r.value,
      ]),
    );
    const want = {
      schema_version: String(SCHEMA_VERSION),
      embedding_model: embedding.model,
      embedding_dimensions: String(embedding.dimensions),
    };
    const stale = Object.entries(want).some(([k, v]) => meta.has(k) && meta.get(k) !== v);
    const exists = (await client.query(`SELECT to_regclass('notes') IS NOT NULL AS ok`)).rows[0].ok as boolean;

    if (stale) {
      logger.info(`[notes] index layout or embedding model changed; rebuilding the disposable index`);
      await client.query('DROP TABLE IF EXISTS conditions, entries, notes CASCADE');
    }
    const created = stale || !exists;

    const dim = Math.trunc(embedding.dimensions);
    // unaccent is schema-qualified (the extension is created in `public` above): pg_dump/pg_restore run with
    // an empty search_path, and the generated tsv/norm columns inline this function while the table is
    // restored, so an unqualified call fails with `text search dictionary "unaccent" does not exist`.
    // CREATE OR REPLACE also fixes indexes created before this change on the next start.
    await client.query(`
      CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
        LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
        AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

      CREATE TABLE IF NOT EXISTS notes (
        id             bigserial PRIMARY KEY,
        user_id        text NOT NULL,
        path           text NOT NULL,
        title          text NOT NULL,
        category       text NOT NULL,
        tags           text[] NOT NULL DEFAULT '{}',
        aliases        text[] NOT NULL DEFAULT '{}',
        names          text NOT NULL,
        name_embedding vector(${dim}),
        reviewed       boolean NOT NULL DEFAULT true,
        fm_updated     date,
        expires_when   text,
        expired_on     date,
        expired_reason text,
        -- The file has a \`> [!reference]\` block (kept out of every search leg; read with notes_read).
        has_reference  boolean NOT NULL DEFAULT false,
        content_hash   text NOT NULL,
        updated_at     timestamptz NOT NULL,
        UNIQUE (user_id, path)
      );

      CREATE TABLE IF NOT EXISTS entries (
        id         bigserial PRIMARY KEY,
        note_id    bigint NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        entry_key  text NOT NULL,
        entry_date date,
        type       text NOT NULL,
        text       text NOT NULL,
        line_hash  text NOT NULL,
        based_on   text[] NOT NULL DEFAULT '{}',
        expires_when text,
        expired_on date,
        expired_reason text,
        norm       text GENERATED ALWAYS AS (lower(immutable_unaccent(text))) STORED,
        tsv        tsvector GENERATED ALWAYS AS (to_tsvector('english', immutable_unaccent(text))) STORED,
        embedding  vector(${dim}) NOT NULL,
        UNIQUE (note_id, entry_key)
      );

      -- Active expiry conditions (of entries, or of the whole note with entry_key '_note'), embedded so
      -- notes_check_expiry can match "what just happened" against them. Expired items have no row.
      CREATE TABLE IF NOT EXISTS conditions (
        id         bigserial PRIMARY KEY,
        note_id    bigint NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        entry_key  text NOT NULL,
        condition  text NOT NULL,
        -- The condition with the note's title and aliases: what is embedded and word-matched.
        context    text NOT NULL,
        line_hash  text NOT NULL,
        tsv        tsvector GENERATED ALWAYS AS (to_tsvector('english', immutable_unaccent(context))) STORED,
        embedding  vector(${dim}) NOT NULL,
        UNIQUE (note_id, entry_key)
      );

      CREATE INDEX IF NOT EXISTS entries_based_on_idx ON entries USING gin (based_on);
      CREATE INDEX IF NOT EXISTS entries_tsv_idx ON entries USING gin (tsv);
      CREATE INDEX IF NOT EXISTS entries_norm_trgm ON entries USING gin (norm gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS notes_names_trgm ON notes USING gin (names gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS notes_user_category ON notes (user_id, category);
      -- Optional once entries exceed ~20k (benchmark decides):
      -- CREATE INDEX entries_vec_idx ON entries USING hnsw (embedding vector_cosine_ops);
    `);
    for (const [k, v] of Object.entries(want)) {
      await client.query(
        'INSERT INTO notes_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
        [k, v],
      );
    }
    return created;
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => undefined);
    client.release();
  }
}
