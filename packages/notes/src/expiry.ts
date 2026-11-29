import { toVectorLiteral, type Db } from './db';
import type { EmbeddingProvider } from './embeddings';
import { NOTE_CONDITION_KEY } from './indexer';
import { buildTsQuery } from './search';

/**
 * An active expiry condition close to an event. The server does not decide whether the event resolves it: the
 * caller (Claude, with the conversation and today's date) judges each candidate and asks the user before expiring.
 */
export interface ExpiryCandidate {
  path: string;
  title: string;
  /** The entry the condition belongs to; omitted for a note-level condition (the whole note). */
  entryId?: string;
  /** The entry line's text (entry-level conditions only). */
  text?: string;
  date?: string | null;
  type?: string;
  condition: string;
  /** Cosine similarity of the event to the condition (with the note's title and aliases); for ordering only. */
  similarity: number;
}

interface Row {
  path: string;
  title: string;
  entry_key: string;
  condition: string;
  text: string | null;
  entry_date: string | null;
  type: string | null;
  similarity: number;
}

/**
 * The user's active expiry conditions closest to `event` (what just happened): conditions sharing words with it
 * first, then by meaning. Retrieval only: there is no threshold, every condition is a candidate up to `limit`.
 */
export async function findExpiryCandidates(
  db: Db,
  embedder: EmbeddingProvider,
  userId: string,
  event: string,
  opts: { limit?: number } = {},
): Promise<ExpiryCandidate[]> {
  const [vector] = await embedder.embedQueries([event]);
  const ts = buildTsQuery(event);
  const limit = Math.min(Math.max(opts.limit ?? 5, 1), 50);
  const res = await db.query<Row>(
    `SELECT n.path, n.title, c.entry_key, c.condition, e.text, e.entry_date::text, e.type,
            1 - (c.embedding <=> $2::vector) AS similarity
     FROM conditions c
     JOIN notes n ON n.id = c.note_id
     LEFT JOIN entries e ON e.note_id = c.note_id AND e.entry_key = c.entry_key
     WHERE n.user_id = $1 AND n.expired_on IS NULL
     ORDER BY (CASE WHEN $3 = '' THEN false ELSE c.tsv @@ to_tsquery('english', immutable_unaccent($3)) END) DESC,
              similarity DESC, n.path, c.entry_key
     LIMIT $4`,
    [userId, toVectorLiteral(vector!), ts, limit],
  );
  return res.rows.map(r => {
    const base = {
      path: r.path,
      title: r.title,
      condition: r.condition,
      similarity: Math.round(r.similarity * 1000) / 1000,
    };
    return r.entry_key === NOTE_CONDITION_KEY
      ? base
      : { ...base, entryId: r.entry_key, text: r.text ?? '', date: r.entry_date, type: r.type ?? '' };
  });
}
