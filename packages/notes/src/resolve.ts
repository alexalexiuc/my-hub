import type { Db } from './db';
import { normalizeForMatch } from './slug';

export interface ExactNote {
  path: string;
  title: string;
  category: string;
  /** Always `name`: the note's title or an alias equals the subject. */
  matchedBy: 'name';
}

/**
 * The note a subject names exactly: same title or alias after case and accent folding. Nothing fuzzy, and no
 * file-slug match (slugs drop characters, so "C++" and "C#" would collide). With several matches the most
 * recently updated one wins. Expired notes are skipped, so a new note on the same subject starts fresh.
 */
export async function findExactNote(db: Db, userId: string, subject: string): Promise<ExactNote | null> {
  const res = await db.query<{ path: string; title: string; category: string }>(
    `SELECT n.path, n.title, n.category
     FROM notes n
     WHERE n.user_id = $1 AND n.expired_on IS NULL AND $2 = ANY (string_to_array(n.names, ' | '))
     ORDER BY COALESCE(n.fm_updated, n.updated_at::date) DESC, n.updated_at DESC, n.path
     LIMIT 1`,
    [userId, normalizeForMatch(subject)],
  );
  const row = res.rows[0];
  return row ? { path: row.path, title: row.title, category: row.category, matchedBy: 'name' } : null;
}

/**
 * Which of `names` already name another (non-expired) note than `exceptPath`, as its title or an alias, after
 * case and accent folding. Maps each such name (as given) to the owning note's path.
 */
export async function findNameOwners(
  db: Db,
  userId: string,
  names: string[],
  exceptPath: string | null,
): Promise<Map<string, string>> {
  const owners = new Map<string, string>();
  if (names.length === 0) return owners;
  const folded = names.map(normalizeForMatch);
  const res = await db.query<{ path: string; names: string }>(
    `SELECT n.path, n.names FROM notes n
     WHERE n.user_id = $1 AND n.expired_on IS NULL AND ($2::text IS NULL OR n.path <> $2)
       AND string_to_array(n.names, ' | ') && $3::text[]
     ORDER BY n.path`,
    [userId, exceptPath, folded],
  );
  for (const row of res.rows) {
    const taken = new Set(row.names.split(' | '));
    names.forEach((name, i) => {
      if (!owners.has(name) && taken.has(folded[i]!)) owners.set(name, row.path);
    });
  }
  return owners;
}
