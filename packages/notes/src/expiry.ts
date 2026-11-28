import { toVectorLiteral, type Db } from './db';
import type { EmbeddingProvider } from './embeddings';
import { NOTE_CONDITION_KEY } from './indexer';
import { buildTsQuery } from './search';

/**
 * Cosine similarity from which a condition counts as a semantic match for an event. multilingual-e5-small scores
 * compress into roughly 0.75-0.95: measured, "I bought a mini PC" vs "Alex buys a mini PC (...)" 0.88, "sold the
 * RAV4" vs "car sold (Toyota RAV4...)" 0.91, while unrelated events stay at or below ~0.83. Word matches (on the
 * condition plus the note's title and aliases, e.g. "NUC") and date matches are separate legs.
 */
export const EXPIRY_MIN_SIMILARITY = 0.84;

/** An active expiry condition that an event may have resolved. */
export interface ExpiryMatch {
  path: string;
  title: string;
  /** The entry the condition belongs to; omitted for a note-level condition (the whole note). */
  entryId?: string;
  /** The entry line's text (entry-level conditions only). */
  text?: string;
  date?: string | null;
  type?: string;
  condition: string;
  /** The date the condition names, when it has one. */
  dueDate: string | null;
  /** `semantic` (close in meaning), `words` (shares words with the event), `date` (its date has passed). */
  matchedBy: ('semantic' | 'words' | 'date')[];
  similarity: number;
}

interface Row {
  path: string;
  title: string;
  entry_key: string;
  condition: string;
  due_date: string | null;
  text: string | null;
  entry_date: string | null;
  type: string | null;
  similarity: number;
  words: boolean;
  due: boolean;
}

/**
 * Matches `event` (what just happened) against the user's active expiry conditions: by meaning (vector), by shared
 * words (English full text) and, for conditions that name a date, once that date is before `today`. Semantic and
 * word matches come first, by similarity; date-only matches follow.
 */
export async function checkExpiry(
  db: Db,
  embedder: EmbeddingProvider,
  userId: string,
  event: string,
  opts: { today: string; limit?: number },
): Promise<ExpiryMatch[]> {
  const [vector] = await embedder.embedQueries([event]);
  const ts = buildTsQuery(event);
  const res = await db.query<Row>(
    `SELECT n.path, n.title, c.entry_key, c.condition, c.due_date::text, e.text, e.entry_date::text, e.type,
            1 - (c.embedding <=> $2::vector) AS similarity,
            CASE WHEN $3 = '' THEN false ELSE c.tsv @@ to_tsquery('english', immutable_unaccent($3)) END AS words,
            (c.due_date IS NOT NULL AND c.due_date < $4::date) AS due
     FROM conditions c
     JOIN notes n ON n.id = c.note_id
     LEFT JOIN entries e ON e.note_id = c.note_id AND e.entry_key = c.entry_key
     WHERE n.user_id = $1 AND n.expired_on IS NULL
     ORDER BY similarity DESC, n.path, c.entry_key`,
    [userId, toVectorLiteral(vector!), ts, opts.today],
  );
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
  return res.rows
    .map(r => {
      const matchedBy: ExpiryMatch['matchedBy'] = [];
      if (r.similarity >= EXPIRY_MIN_SIMILARITY) matchedBy.push('semantic');
      if (r.words) matchedBy.push('words');
      if (r.due) matchedBy.push('date');
      return { r, matchedBy };
    })
    .filter(({ matchedBy }) => matchedBy.length > 0)
    .sort((a, b) => Number(a.matchedBy[0] === 'date') - Number(b.matchedBy[0] === 'date'))
    .slice(0, limit)
    .map(({ r, matchedBy }) => {
      const base = {
        path: r.path,
        title: r.title,
        condition: r.condition,
        dueDate: r.due_date,
        matchedBy,
        similarity: Math.round(r.similarity * 1000) / 1000,
      };
      return r.entry_key === NOTE_CONDITION_KEY
        ? base
        : { ...base, entryId: r.entry_key, text: r.text ?? '', date: r.entry_date, type: r.type ?? '' };
    });
}
