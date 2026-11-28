import { omitUndefined } from '@my-hub/shared/utils';
import type { Db } from './db';
import { categoryOf } from './store';

/** One note without its entries: enough to decide which notes to read. */
export interface NoteHeader {
  path: string;
  title: string;
  category: string;
  aliases: string[];
  tags: string[];
  entryCount: number;
  /** The `updated` frontmatter date, or null. */
  updated: string | null;
  /** Text of the first entry, else the first non-empty body line, else null. */
  firstLine: string | null;
  reviewed: boolean;
  /** Set only when the note has a note-level expiry condition. */
  expiresWhen?: string;
  /** Set only on expired notes (with `includeExpired`): `YYYY-MM-DD reason`. */
  expired?: string;
  /** Rank score, set only on ranked results (search-based browse, review suggestions). */
  score?: number;
  matchedBy?: string[];
}

export interface HeaderFilter {
  category?: string;
  tag?: string;
  /** YYYY-MM-DD: only notes updated on or after this day. */
  updatedSince?: string;
  unreviewedOnly?: boolean;
  /** Restrict to these note paths. */
  paths?: string[];
  /** Also list expired notes (and count their expired entries). Default false. */
  includeExpired?: boolean;
  /**
   * Only stale notes: a date-based expiry condition (note or active entry) whose date is before `today`, or a
   * `price` entry older than 90 days with no condition on it or on the note.
   */
  staleOnly?: boolean;
  /** The user's local date (YYYY-MM-DD) for `staleOnly`. Defaults to the database's current date. */
  today?: string;
}

/** Days after which a `price` entry with no expiry condition counts as stale. */
export const STALE_PRICE_DAYS = 90;

/** SQL for a note's last-update day: the frontmatter date, else the day it was indexed. */
const UPDATED_DAY_SQL = 'COALESCE(n.fm_updated, n.updated_at::date)';
/** `$8` = includeExpired: entries counted for a header. */
const LIVE_ENTRY_SQL = `e.note_id = n.id AND e.entry_key <> '_body' AND ($8::boolean OR e.expired_on IS NULL)`;

interface Row {
  path: string;
  title: string;
  category: string;
  aliases: string[];
  tags: string[];
  n: string;
  updated: string | null;
  first_line: string | null;
  reviewed: boolean;
  expires_when: string | null;
  expired: string | null;
}

/** A category folder with the number of notes in it. */
export interface CategoryCount {
  name: string;
  notes: number;
}

/** The user's categories with note counts, most used first, then by name. */
export async function fetchCategories(db: Db, userId: string): Promise<CategoryCount[]> {
  // Counted by folder, not the frontmatter `category` column: the folder is what notes_remember writes to, and a
  // hand-edited note may carry a different frontmatter value.
  const res = await db.query<{ path: string }>('SELECT path FROM notes WHERE user_id = $1', [userId]);
  const counts = new Map<string, number>();
  for (const { path } of res.rows) {
    const name = categoryOf(path);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, notes]) => ({ name, notes }))
    .sort((a, b) => b.notes - a.notes || a.name.localeCompare(b.name));
}

/** Fetches note headers matching the filter, ordered by category then title (or oldest-update first). */
export async function fetchHeaders(
  db: Db,
  userId: string,
  filter: HeaderFilter,
  opts: { limit?: number; oldestFirst?: boolean } = {},
): Promise<NoteHeader[]> {
  const res = await db.query<Row>(
    `SELECT n.path, n.title, n.category, n.aliases, n.tags, n.reviewed, n.fm_updated::text AS updated,
            n.expires_when,
            CASE WHEN n.expired_on IS NULL THEN NULL
                 ELSE concat_ws(' ', n.expired_on::text, NULLIF(n.expired_reason, '')) END AS expired,
            (SELECT count(*) FROM entries e WHERE ${LIVE_ENTRY_SQL})::text AS n,
            COALESCE(
              (SELECT e.text FROM entries e WHERE ${LIVE_ENTRY_SQL} ORDER BY e.id LIMIT 1),
              (SELECT NULLIF(split_part(e.text, E'\\n', 1), '') FROM entries e WHERE e.note_id = n.id AND e.entry_key = '_body')
            ) AS first_line
     FROM notes n
     WHERE n.user_id = $1
       AND ($2::text IS NULL OR n.category = $2)
       AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM unnest(n.tags) t WHERE lower(t) = lower($3)))
       AND ($4::date IS NULL OR ${UPDATED_DAY_SQL} >= $4::date)
       AND (NOT $5::boolean OR NOT n.reviewed)
       AND ($6::text[] IS NULL OR n.path = ANY($6))
       AND ($8::boolean OR n.expired_on IS NULL)
       AND (NOT $9::boolean OR EXISTS (
             SELECT 1 FROM conditions c WHERE c.note_id = n.id AND c.due_date < COALESCE($10::date, current_date))
           OR (n.expires_when IS NULL AND EXISTS (
             SELECT 1 FROM entries e WHERE e.note_id = n.id AND e.type = 'price' AND e.expires_when IS NULL
               AND e.expired_on IS NULL
               AND e.entry_date < COALESCE($10::date, current_date) - ${STALE_PRICE_DAYS})))
     ORDER BY ${opts.oldestFirst ? `${UPDATED_DAY_SQL}, n.updated_at, n.path` : 'n.category, n.title, n.path'}
     LIMIT $7`,
    [
      userId,
      filter.category ?? null,
      filter.tag ?? null,
      filter.updatedSince ?? null,
      filter.unreviewedOnly ?? false,
      filter.paths ?? null,
      opts.limit ?? 200,
      filter.includeExpired ?? false,
      filter.staleOnly ?? false,
      filter.today ?? null,
    ],
  );
  return res.rows.map(r => ({
    path: r.path,
    title: r.title,
    category: r.category,
    aliases: r.aliases,
    tags: r.tags,
    entryCount: Number(r.n),
    updated: r.updated,
    firstLine: r.first_line,
    reviewed: r.reviewed,
    ...omitUndefined({ expiresWhen: r.expires_when ?? undefined, expired: r.expired ?? undefined }),
  }));
}
