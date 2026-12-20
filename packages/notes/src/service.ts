import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { UserInputError, dedupeTrimmed, isIsoDateStr, logger, omitUndefined } from '@my-hub/shared/utils';
import { ensureSchema, type Db } from './db';
import { type EmbeddingProvider } from './embeddings';
import { fetchCategories, fetchHeaders, type CategoryCount, type HeaderFilter, type NoteHeader } from './headers';
import { Indexer, type IndexResult } from './indexer';
import {
  DEFAULT_ENTRY_TYPE,
  ENTRY_TYPES,
  appendEntry,
  createNoteText,
  fieldValue,
  formatExpired,
  hasUndo,
  isEmptyNote,
  listEntries,
  oneLine,
  parseNote,
  readFrontmatter,
  readReference,
  removeEntry,
  replaceEntry,
  serializeNote,
  setFrontmatterKey,
  setFrontmatterList,
  setFrontmatterScalar,
  setReference,
  withUndo,
} from './markdown';
import { findExpiryCandidates, type ExpiryCandidate } from './expiry';
import { findExactNote, findNameOwners } from './resolve';
import {
  ENTRY_EXTRA_COLS,
  entryExtras,
  searchNotes,
  type SearchEntry,
  type SearchHit,
  type SearchOptions,
  type SearchResult,
} from './search';
import { normalizeForMatch, slugify } from './slug';
import { NoteStore, assertNotePath, categoryOf, defaultTitle, userDirName } from './store';

export interface NotesRuntimeConfig {
  db: Db;
  embedder: EmbeddingProvider;
  /** Root directory; each user gets `<root>/<userId>/`. */
  root: string;
}

export interface RememberInput {
  /** What the note is about (a product, service or topic). Appended to the note with exactly this title or alias, else a new note. */
  subject: string;
  text: string;
  /** Entry type; defaults to `note`. */
  type?: string;
  /** Skips subject matching: append to (or create) exactly this note. */
  path?: string;
  /** Folder for a newly created note (default `misc`). */
  category?: string;
  tags?: string[];
  aliases?: string[];
  /** YYYY-MM-DD; defaults to today. */
  date?: string;
  /** Condition that makes this entry obsolete ("voucher used or after 2026-12-31"). */
  expiresWhen?: string;
  /** Condition that makes the whole note obsolete; set on the note (new or existing). */
  noteExpiresWhen?: string;
  /** Ids of the entries this fact was derived from (provenance). */
  basedOn?: string[];
  /** How to roll the change back (a command or a script path). Appended as `Undo: …`; required for `change`. */
  undo?: string;
}

export interface WriteOptions {
  /** The user's local date (YYYY-MM-DD), stamped as `updated`. Defaults to the UTC date. */
  today?: string;
}

export interface RememberResult {
  status: 'saved';
  path: string;
  title: string;
  created: boolean;
  /** How an existing note was found: its file slug, its title/alias, or the explicit `path`. Null when created. */
  matchedBy: 'path' | 'name' | null;
  entryId: string;
  /** Set only when this call created the first note of a category. */
  newCategory?: true;
  /** Set with `newCategory`: the categories that existed before this write (the new one is not in it). */
  existingCategories?: string[];
  /** Aliases not added because another note already has that name (title or alias). */
  skippedAliases?: { alias: string; ownedBy: string }[];
  /** Set when the note has a reference block (unindexed text): read it with `read` before relying on the note. */
  hasReference?: true;
  timings: { totalMs: number };
}

export interface RecentEntry extends SearchEntry {
  path: string;
  title: string;
}

/** An entry whose `basedOn` points at an entry that was just edited, deleted or expired. */
export interface DependentEntry {
  path: string;
  id: string;
  text: string;
  /** Which of the changed entry ids it is based on. */
  basedOn: string[];
}

export interface EntryChangeResult {
  path: string;
  /** Entries built on the changed entry: review them and fix or remove them too. Empty when none. */
  affectedEntries: DependentEntry[];
  /** Set when `affectedEntries` is not empty. */
  warning?: string;
}

export interface MoveResult {
  from: string;
  to: string;
  category: string;
  /** Set when the move created the category folder. */
  newCategory?: true;
  /** Set when the move left the old category empty (it no longer exists). */
  removedCategory?: string;
}

export interface BrowseOptions extends Pick<
  HeaderFilter,
  'category' | 'tag' | 'updatedSince' | 'unreviewedOnly' | 'includeExpired' | 'expiringOnly'
> {
  /** 1-5 phrasings; when given, notes are ranked by hybrid search instead of ordered by category and title. */
  queries?: string[];
  /** Default 50, max 200. */
  limit?: number;
}

export interface ReviewQueue {
  items: { note: NoteHeader; similar: NoteHeader[] }[];
  /** Unreviewed notes beyond this page. */
  remaining: number;
}

export interface MergeResult {
  into: string;
  from: string;
  movedEntries: number;
  /** Entries of `from` not moved because `into` already has an entry with exactly the same text. */
  skippedDuplicates: number;
  /** Ids that had to change because `into` already used them. Omitted when every id was kept. */
  renamedIds?: { from: string; to: string }[];
  /** The aliases `into` has after the merge. */
  aliases: string[];
}

const utcToday = () => new Date().toISOString().slice(0, 10);

/** The warning returned with `affectedEntries`. */
const dependentsWarning = (n: number) =>
  `${n} other ${n === 1 ? 'entry was' : 'entries were'} based on this one: check ${n === 1 ? 'it' : 'them'} and ` +
  'fix (notes_edit_entry) or remove (notes_delete_entry) what is no longer true.';
/** The later of two YYYY-MM-DD dates, so `updated` never moves backwards. */
const laterDate = (a: string | null, b: string): string => (a && isIsoDateStr(a) && a > b ? a : b);

/** `existing` plus the `extra` values not already in it (case-insensitive, whitespace collapsed to one line). */
const mergeUnique = (existing: string[], extra: string[]): string[] => [
  ...existing,
  ...dedupeTrimmed(extra.map(oneLine), new Set(existing.map(v => v.toLowerCase()))),
];

/** Shared state for all users: database, embedder, config. Create once with `createNotesRuntime`. */
export class NotesRuntime {
  private services = new Map<string, NotesService>();
  /** True when the index tables were just (re)created and every file must be indexed. */
  rebuilt = false;

  constructor(readonly config: NotesRuntimeConfig) {}

  get embedder(): EmbeddingProvider {
    return this.config.embedder;
  }

  get db(): Db {
    return this.config.db;
  }

  forUser(userId: string): NotesService {
    let s = this.services.get(userId);
    if (!s) this.services.set(userId, (s = new NotesService(this, userId)));
    return s;
  }

  /** Loads the model and indexes every user directory that changed on disk since the last run. */
  async start(): Promise<void> {
    await this.embedder.ready();
    const dirs = await readdir(this.config.root, { withFileTypes: true }).catch(() => []);
    for (const d of dirs) {
      if (!d.isDirectory() || d.name.startsWith('.')) continue;
      // One user's broken directory must not keep the others (or the server) from starting.
      try {
        await this.forUser(d.name).sync();
      } catch (err) {
        logger.warn(
          `[notes] initial sync of user ${d.name} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  async close(): Promise<void> {
    await this.db.end();
  }
}

async function deleteUserData(db: Db, store: NoteStore, userId: string): Promise<void> {
  // 42P01: the index tables were never created, so there are no rows to delete.
  await db.query('DELETE FROM notes WHERE user_id = $1', [userId]).catch((err: { code?: string }) => {
    if (err.code !== '42P01') throw err;
  });
  await store.destroy();
}

/**
 * Deletes a user's notes (index rows and files) with only a database pool, without loading the embedding model or
 * syncing anyone. Use `NotesService.deleteAll` instead when the runtime is up, so the user's writes stay serialised.
 */
export function deleteAllUserNotes(opts: { db: Db; root: string; userId: string }): Promise<void> {
  return deleteUserData(opts.db, new NoteStore(join(opts.root, userDirName(opts.userId))), opts.userId);
}

/** Opens the schema (rebuilding it if the embedding model changed) and returns a runtime. */
export async function createNotesRuntime(config: NotesRuntimeConfig): Promise<NotesRuntime> {
  const runtime = new NotesRuntime(config);
  runtime.rebuilt = await ensureSchema(config.db, config.embedder);
  return runtime;
}

/** All note operations for one user. Writes are serialised, indexed before returning. */
export class NotesService {
  readonly store: NoteStore;
  private readonly indexer: Indexer;
  private synced: Promise<void> | null = null;

  constructor(
    private readonly rt: NotesRuntime,
    readonly userId: string,
  ) {
    this.store = new NoteStore(join(rt.config.root, userDirName(userId)));
    this.indexer = new Indexer(rt.db, this.store, rt.embedder, userId);
  }

  /** Indexes files that changed outside the app (Obsidian, a restored backup). Runs once; later calls reuse it. */
  sync(opts: { full?: boolean } = {}): Promise<{ files: number; embedded: number; removedNotes: number }> {
    const run = this.store.serialize(() => this.indexer.syncAll(opts));
    this.track(run);
    return run;
  }

  /**
   * Remembers `run` as the current sync. The stored copy has its own handler (it clears itself on failure so the
   * next call retries) and so can never be an unhandled rejection; callers that await it still see the error.
   */
  private track(run: Promise<unknown>): Promise<void> {
    const p = run.then(() => undefined);
    p.catch(() => {
      if (this.synced === p) this.synced = null;
    });
    this.synced = p;
    return p;
  }

  private async ready(): Promise<void> {
    await this.store.init();
    if (this.synced) await this.synced;
    else await this.sync();
  }

  /** Inside the write queue: re-syncs from the files when an earlier write could not index (a stale index). */
  private async ensureFresh(): Promise<void> {
    if (this.synced === null) await this.track(this.indexer.syncAll());
  }

  /**
   * Indexes files after they are written. The files are already the source of truth, so an index failure (embedder
   * timeout, database hiccup) must not fail the write: the caller would retry and save the fact twice. It is
   * logged, and the next call re-syncs this user from the files.
   */
  private async indexAfterWrite(...paths: string[]): Promise<void> {
    try {
      for (const path of paths) await this.indexer.indexFile(path);
    } catch (err) {
      logger.warn(
        `[notes] indexing ${paths.join(', ')} failed; will re-sync on next use: ${err instanceof Error ? err.message : String(err)}`,
      );
      this.synced = null;
    }
  }

  async search(opts: SearchOptions): Promise<SearchResult> {
    await this.ready();
    return searchNotes(this.rt.db, this.rt.embedder, this.userId, opts);
  }

  /** The whole file, plus its reference block (unindexed text) pulled out, or null when it has none. */
  async read(path: string): Promise<{ path: string; reference: string | null; content: string }> {
    assertNotePath(path);
    await this.store.init();
    const content = await this.store.read(path);
    if (content === null)
      throw new UserInputError(`No note at "${path}". Use notes_search or notes_browse to find the path.`);
    return { path, reference: readReference(parseNote(content)), content };
  }

  /**
   * Sets, replaces or (null / blank) clears the note's reference block: any text kept in the
   * file, shown by `read`, never embedded or searched. Entries and their ids are untouched.
   */
  async setReference(
    path: string,
    text: string | null,
    opts: WriteOptions = {},
  ): Promise<{ path: string; reference: string | null }> {
    let reference: string | null = null;
    await this.mutate(path, 'reference', opts, note => {
      setReference(note, text);
      reference = readReference(note);
    });
    return { path, reference };
  }

  /**
   * Appends an entry to the note whose title or an alias equals `subject` exactly, or creates a new (unreviewed)
   * note. Never guesses: near-duplicates are left for the review pass (`reviewQueue` + `merge`).
   */
  async remember(input: RememberInput): Promise<RememberResult> {
    const t0 = performance.now();
    await this.ready();
    const subject = oneLine(input.subject);
    if (!subject) throw new UserInputError('subject must not be empty');
    if (!input.text.trim()) throw new UserInputError('text must not be empty');
    const type = input.type ?? DEFAULT_ENTRY_TYPE;
    const text = withUndo(input.text, input.undo);
    assertUndo(type, text);
    const date = input.date ?? utcToday();
    if (!isIsoDateStr(date)) throw new UserInputError(`date must be a real calendar date (YYYY-MM-DD), got "${date}".`);

    return this.store.serialize(async () => {
      await this.ensureFresh();
      let path: string;
      let created = false;
      let matchedBy: RememberResult['matchedBy'] = null;

      if (input.path) {
        assertNotePath(input.path);
        path = input.path;
        created = !(await this.store.exists(path));
        if (!created) matchedBy = 'path';
      } else {
        const exact = await findExactNote(this.rt.db, this.userId, subject);
        if (exact) {
          path = exact.path;
          matchedBy = exact.matchedBy;
        } else {
          path = await this.freshPath(input.category ?? 'misc', subject);
          created = true;
        }
      }

      // Categories before this write, only when creating: a new folder is reported with the ones that existed.
      const existing = created ? (await fetchCategories(this.rt.db, this.userId)).map(c => c.name) : [];
      const opensCategory = created && !existing.includes(categoryOf(path));

      const source =
        (await this.store.read(path)) ??
        createNoteText({
          title: subject,
          category: categoryOf(path),
          tags: [],
          aliases: [],
          updated: date,
          reviewed: false,
        });
      const note = parseNote(source);
      const fm = readFrontmatter(note, { title: subject, category: categoryOf(path) });

      // An alias another note already answers to would make two notes claim one name: skip it and say so.
      const wanted = dedupeTrimmed((input.aliases ?? []).map(oneLine));
      const owners = await findNameOwners(this.rt.db, this.userId, wanted, created ? null : path);
      const aliases = mergeUnique(
        fm.aliases,
        wanted.filter(a => !owners.has(a)),
      );
      if (aliases.length !== fm.aliases.length) setFrontmatterList(note, 'aliases', aliases);
      const tags = mergeUnique(fm.tags, input.tags ?? []);
      if (tags.length !== fm.tags.length) setFrontmatterList(note, 'tags', tags);
      if (input.noteExpiresWhen?.trim()) setFrontmatterScalar(note, 'expires', fieldValue(input.noteExpiresWhen));

      const entryId = appendEntry(
        note,
        {
          date,
          type,
          text,
          basedOn: input.basedOn,
          expiresWhen: input.expiresWhen?.trim() || null,
        },
        await this.usedEntryIds(),
      );
      // A back-dated entry must not make the note look stale.
      setFrontmatterKey(note, 'updated', laterDate(fm.updated, date));
      await this.store.write(path, serializeNote(note));
      await this.indexAfterWrite(path);

      const result: RememberResult = {
        status: 'saved',
        path,
        title: fm.title,
        created,
        matchedBy,
        entryId,
        timings: { totalMs: Math.round((performance.now() - t0) * 100) / 100 },
      };
      return Object.assign(
        result,
        omitUndefined({
          newCategory: opensCategory ? (true as const) : undefined,
          existingCategories: opensCategory ? existing : undefined,
          skippedAliases: owners.size ? [...owners].map(([alias, ownedBy]) => ({ alias, ownedBy })) : undefined,
          hasReference: readReference(note) !== null ? (true as const) : undefined,
        }),
      );
    });
  }

  /**
   * Rewrites one entry line (text, type and/or expiry condition; `expiresWhen: null` clears it). Returns the
   * entries based on it (`affectedEntries`), which may need the same fix.
   */
  async editEntry(
    path: string,
    entryId: string,
    patch: { text?: string; type?: string; expiresWhen?: string | null; undo?: string },
    opts: WriteOptions = {},
  ): Promise<EntryChangeResult> {
    if (
      patch.text === undefined &&
      patch.type === undefined &&
      patch.expiresWhen === undefined &&
      patch.undo === undefined
    )
      throw new UserInputError('Pass text, type, expiresWhen and/or undo.');
    const expiresWhen = patch.expiresWhen === undefined ? undefined : patch.expiresWhen?.trim() || null;
    await this.mutate(path, `~entry ^${entryId}`, opts, note => {
      const target = listEntries(note).find(e => e.key === entryId);
      if (!target) throw new UserInputError(`No entry ^${entryId} in ${path}.`);
      const type = patch.type ?? target.type;
      // `undo` replaces an existing Undo: clause rather than adding a second one.
      const base = patch.text ?? target.text;
      const text = patch.undo === undefined ? base : withUndo(base.replace(/\s*\bundo:.*$/i, ''), patch.undo);
      assertUndo(type, text);
      const changed = text !== target.text ? text : undefined;
      replaceEntry(note, entryId, omitUndefined({ text: changed, type: patch.type, expiresWhen }));
    });
    return this.withDependents(path, [entryId]);
  }

  /**
   * Deletes one entry. A note left with no entries and no free text is deleted too (`noteDeleted`). Entries based
   * on it are returned (`affectedEntries`) but do not block the delete.
   */
  async deleteEntry(
    path: string,
    entryId: string,
    opts: WriteOptions = {},
  ): Promise<EntryChangeResult & { noteDeleted: boolean }> {
    let noteDeleted = false;
    await this.mutate(path, `-entry ^${entryId}`, opts, note => {
      if (!removeEntry(note, entryId)) throw new UserInputError(`No entry ^${entryId} in ${path}.`);
      noteDeleted = isEmptyNote(note);
      return noteDeleted ? 'remove' : 'write';
    });
    return { ...(await this.withDependents(path, [entryId])), noteDeleted };
  }

  /**
   * Sets (or with null clears) the expiry condition of one entry, or of the whole note when `entryId` is omitted.
   */
  async setExpiry(
    path: string,
    entryId: string | undefined,
    expiresWhen: string | null,
    opts: WriteOptions = {},
  ): Promise<{ path: string; entryId?: string; expiresWhen: string | null }> {
    const value = expiresWhen?.trim() ? fieldValue(expiresWhen) : null;
    await this.mutate(path, `expires ${entryId ?? 'note'}`, opts, note => {
      if (entryId === undefined) setFrontmatterScalar(note, 'expires', value);
      else if (!replaceEntry(note, entryId, { expiresWhen: value }))
        throw new UserInputError(`No entry ^${entryId} in ${path}.`);
    });
    return { path, ...omitUndefined({ entryId }), expiresWhen: value };
  }

  /**
   * Archives one entry, or the whole note when `entryId` is omitted: it stays in the file, marked
   * `expired: <date> <reason>`, and is hidden from search, browse and recent unless `includeExpired` is set.
   */
  async expire(
    path: string,
    entryId: string | undefined,
    reason: string,
    opts: WriteOptions = {},
  ): Promise<EntryChangeResult & { entryId?: string; expired: string }> {
    const expired = { date: opts.today ?? utcToday(), reason: fieldValue(reason) };
    if (!expired.reason) throw new UserInputError('reason must not be empty');
    let ids: string[] = [];
    await this.mutate(path, `expire ${entryId ?? 'note'}`, opts, note => {
      const entries = listEntries(note);
      if (entryId === undefined) {
        const fm = readFrontmatter(note, { title: defaultTitle(path), category: categoryOf(path) });
        if (fm.expired) throw new UserInputError(`${path} already expired on ${fm.expired.date}.`);
        setFrontmatterScalar(note, 'expired', formatExpired(expired));
        ids = entries.filter(e => !e.expired).map(e => e.key);
        return;
      }
      const target = entries.find(e => e.key === entryId);
      if (!target) throw new UserInputError(`No entry ^${entryId} in ${path}.`);
      if (target.expired) throw new UserInputError(`Entry ^${entryId} already expired on ${target.expired.date}.`);
      replaceEntry(note, entryId, { expired });
      ids = [entryId];
    });
    return {
      ...(await this.withDependents(path, ids)),
      ...omitUndefined({ entryId }),
      expired: formatExpired(expired),
    };
  }

  /**
   * The active expiry conditions closest to `event`, for the caller to judge. Nothing is decided or changed here;
   * expire the ones the user confirms with `expire`.
   */
  async checkExpiry(event: string, opts: { limit?: number } = {}): Promise<ExpiryCandidate[]> {
    if (!event.trim()) throw new UserInputError('event must not be empty');
    await this.ready();
    return findExpiryCandidates(this.rt.db, this.rt.embedder, this.userId, event, opts);
  }

  /**
   * Moves a note to another category folder. The file is unchanged apart from its `category:` line, so entries,
   * ids, aliases, tags and expiry stay; the index row is renamed in place, so no entry is re-embedded.
   */
  async move(path: string, newCategory: string): Promise<MoveResult> {
    assertNotePath(path);
    const category = slugify(newCategory);
    const to = `${category}/${path.replace(/^.*\//, '')}`;
    if (to === path) throw new UserInputError(`${path} is already in "${category}".`);
    await this.ready();
    return this.store.serialize(async () => {
      await this.ensureFresh();
      const source = await this.store.read(path);
      if (source === null) throw new UserInputError(`No note at "${path}".`);
      if (await this.store.exists(to)) throw new UserInputError(`A note already exists at "${to}".`);
      const before = (await fetchCategories(this.rt.db, this.userId)).map(c => c.name);
      const note = parseNote(source);
      setFrontmatterKey(note, 'category', category);
      await this.store.write(to, serializeNote(note));
      await this.store.remove(path);
      const emptied = await this.store.pruneFolder(path);
      try {
        await this.rt.db.query('UPDATE notes SET path = $3, category = $4 WHERE user_id = $1 AND path = $2', [
          this.userId,
          path,
          to,
          category,
        ]);
      } catch (err) {
        logger.warn(
          `[notes] renaming ${path} in the index failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        this.synced = null;
      }
      await this.indexAfterWrite(path, to);
      const result: MoveResult = { from: path, to, category };
      return Object.assign(
        result,
        omitUndefined({
          newCategory: before.includes(category) ? undefined : (true as const),
          removedCategory: emptied ? categoryOf(path) : undefined,
        }),
      );
    });
  }

  /** Adds an alias. Rejected when another note already has that name as its title or an alias. */
  async addAlias(path: string, alias: string, opts: WriteOptions = {}): Promise<{ path: string; aliases: string[] }> {
    const value = oneLine(alias);
    if (!value) throw new UserInputError('alias must not be empty');
    assertNotePath(path);
    await this.ready();
    const owner = (await findNameOwners(this.rt.db, this.userId, [value], path)).get(value);
    if (owner)
      throw new UserInputError(
        `"${value}" already names ${owner}. Two notes cannot share a name; remove it there first or pick another alias.`,
      );
    let aliases: string[] = [];
    await this.mutate(path, `+alias ${value}`, opts, note => {
      const fm = readFrontmatter(note, { title: defaultTitle(path), category: '' });
      aliases = mergeUnique(fm.aliases, [value]);
      setFrontmatterList(note, 'aliases', aliases);
    });
    return { path, aliases };
  }

  /** Removes an alias (case and accents ignored). */
  async removeAlias(
    path: string,
    alias: string,
    opts: WriteOptions = {},
  ): Promise<{ path: string; aliases: string[] }> {
    return this.removeListItem(path, 'aliases', alias, opts).then(({ items }) => ({ path, aliases: items }));
  }

  /** Removes a note-level tag (case and accents ignored). */
  async removeTag(path: string, tag: string, opts: WriteOptions = {}): Promise<{ path: string; tags: string[] }> {
    return this.removeListItem(path, 'tags', tag.replace(/^#/, ''), opts).then(({ items }) => ({ path, tags: items }));
  }

  private async removeListItem(
    path: string,
    key: 'aliases' | 'tags',
    value: string,
    opts: WriteOptions,
  ): Promise<{ items: string[] }> {
    const folded = normalizeForMatch(value);
    if (!folded) throw new UserInputError(`${key === 'aliases' ? 'alias' : 'tag'} must not be empty`);
    let items: string[] = [];
    await this.mutate(path, `-${key} ${value}`, opts, note => {
      const current = readFrontmatter(note, { title: defaultTitle(path), category: '' })[key];
      items = current.filter(v => normalizeForMatch(v) !== folded);
      if (items.length === current.length)
        throw new UserInputError(
          `${path} has no ${key === 'aliases' ? 'alias' : 'tag'} "${value}" (it has: ${current.join(', ') || 'none'}).`,
        );
      setFrontmatterList(note, key, items);
    });
    return { items };
  }

  /** Newest entries across all notes, by entry date. Expired notes and entries are left out unless asked for. */
  async recent(limit = 10, opts: { includeExpired?: boolean } = {}): Promise<RecentEntry[]> {
    await this.ready();
    const res = await this.rt.db.query<{
      path: string;
      title: string;
      id: string;
      date: string | null;
      type: string;
      text: string;
      based_on: string[];
      expires_when: string | null;
      expired: string | null;
    }>(
      `SELECT n.path, n.title, e.entry_key AS id, e.entry_date::text AS date, e.type, e.text, ${ENTRY_EXTRA_COLS}
       FROM entries e JOIN notes n ON n.id = e.note_id
       WHERE n.user_id = $1 AND e.entry_key <> '_body'
         AND ($3::boolean OR (n.expired_on IS NULL AND e.expired_on IS NULL))
       ORDER BY e.entry_date DESC NULLS LAST, e.id DESC LIMIT $2`,
      [this.userId, Math.min(Math.max(limit, 1), 50), opts.includeExpired ?? false],
    );
    return res.rows.map(r => ({
      path: r.path,
      title: r.title,
      id: r.id,
      date: r.date,
      type: r.type,
      text: r.text,
      ...entryExtras(r),
    }));
  }

  /** All of the user's categories with their note counts, most used first, then by name. */
  async categories(): Promise<CategoryCount[]> {
    await this.ready();
    return fetchCategories(this.rt.db, this.userId);
  }

  /** Note headers, filtered, and ranked by hybrid search when `queries` are given. */
  async browse(opts: BrowseOptions = {}): Promise<NoteHeader[]> {
    await this.ready();
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const filter: HeaderFilter = omitUndefined({
      category: opts.category,
      tag: opts.tag,
      updatedSince: opts.updatedSince,
      unreviewedOnly: opts.unreviewedOnly,
      includeExpired: opts.includeExpired,
      expiringOnly: opts.expiringOnly,
    });
    if (!opts.queries?.length) return fetchHeaders(this.rt.db, this.userId, filter, { limit });

    // The search takes the category; the other filters are applied to its (widened) result list.
    const postFilters =
      filter.tag !== undefined || filter.updatedSince !== undefined || filter.unreviewedOnly || filter.expiringOnly;
    const { hits } = await searchNotes(this.rt.db, this.rt.embedder, this.userId, {
      queries: opts.queries,
      category: opts.category,
      includeExpired: opts.includeExpired,
      limit: postFilters ? 200 : limit,
    });
    return (await this.rankedHeaders(hits, filter)).slice(0, limit);
  }

  /** Unreviewed notes (oldest first), each with the existing notes most similar to it. */
  async reviewQueue({
    limit = 10,
    suggestions = 5,
  }: { limit?: number; suggestions?: number } = {}): Promise<ReviewQueue> {
    await this.ready();
    const pageSize = Math.min(Math.max(limit, 1), 50);
    const unreviewed = await fetchHeaders(
      this.rt.db,
      this.userId,
      { unreviewedOnly: true },
      { limit: 100000, oldestFirst: true },
    );
    const items: ReviewQueue['items'] = [];
    for (const note of unreviewed.slice(0, pageSize)) {
      const { hits } = await searchNotes(this.rt.db, this.rt.embedder, this.userId, {
        queries: [note.title, ...note.aliases.slice(0, 4)],
        limit: suggestions + 1,
      });
      const similar = (
        await this.rankedHeaders(
          hits.filter(h => h.path !== note.path),
          {},
        )
      ).slice(0, suggestions);
      items.push({ note, similar });
    }
    return { items, remaining: unreviewed.length - items.length };
  }

  /**
   * Folds note `from` into `into` in one write: entries (with their dates and types), aliases (including `from`'s
   * title), tags and free body text move over, then `from` is deleted.
   */
  async merge(from: string, into: string): Promise<MergeResult> {
    assertNotePath(from);
    assertNotePath(into);
    if (from === into) throw new UserInputError('Cannot merge a note into itself.');
    await this.ready();
    return this.store.serialize(async () => {
      const [fromSource, intoSource] = await Promise.all([this.store.read(from), this.store.read(into)]);
      if (fromSource === null) throw new UserInputError(`No note at "${from}".`);
      if (intoSource === null) throw new UserInputError(`No note at "${into}".`);
      const src = parseNote(fromSource);
      const dst = parseNote(intoSource);
      const srcFm = readFrontmatter(src, { title: defaultTitle(from), category: categoryOf(from) });
      const dstFm = readFrontmatter(dst, { title: defaultTitle(into), category: categoryOf(into) });

      // Entries keep their ^ids (ids from notes_search/notes_recent stay valid); only an id `into` already uses is
      // replaced. An entry whose text `into` already has word for word is dropped as a duplicate.
      const dstTexts = new Set(listEntries(dst).map(e => e.text.trim()));
      const usedIds = await this.usedEntryIds();
      let movedEntries = 0;
      let skippedDuplicates = 0;
      const renamedIds: { from: string; to: string }[] = [];
      for (const e of listEntries(src)) {
        if (dstTexts.has(e.text.trim())) {
          skippedDuplicates++;
          continue;
        }
        const id = appendEntry(
          dst,
          {
            date: e.date,
            type: e.type,
            text: e.text,
            id: e.id,
            basedOn: e.basedOn,
            expiresWhen: e.expiresWhen,
            expired: e.expired,
          },
          usedIds,
        );
        if (e.id && id !== e.id) renamedIds.push({ from: e.id, to: id });
        dstTexts.add(e.text.trim());
        movedEntries++;
      }
      if (!dstFm.expiresWhen && srcFm.expiresWhen) setFrontmatterScalar(dst, 'expires', srcFm.expiresWhen);

      const dstTitle = dstFm.title.trim().toLowerCase();
      const aliases = mergeUnique(
        dstFm.aliases,
        [srcFm.title, ...srcFm.aliases].filter(a => a.trim().toLowerCase() !== dstTitle),
      );
      if (aliases.length !== dstFm.aliases.length) setFrontmatterList(dst, 'aliases', aliases);
      const tags = mergeUnique(dstFm.tags, srcFm.tags);
      if (tags.length !== dstFm.tags.length) setFrontmatterList(dst, 'tags', tags);

      // Reference blocks merge into one (into's first, then from's); the rest of from's free text is appended.
      const srcReference = readReference(src);
      if (srcReference) setReference(dst, [readReference(dst), srcReference].filter(Boolean).join('\n\n'));
      setReference(src, null);
      const freeText = src.body.filter(l => l.kind === 'text').map(l => l.raw);
      while (freeText.length && freeText[0]!.trim() === '') freeText.shift();
      while (freeText.length && freeText.at(-1)!.trim() === '') freeText.pop();
      if (freeText.length) {
        dst.body.push(...['', ...freeText].map(raw => ({ kind: 'text' as const, raw })));
        dst.trailingNewline = true;
      }

      const updated = [srcFm.updated, dstFm.updated]
        .filter((d): d is string => !!d)
        .sort()
        .at(-1);
      if (updated) setFrontmatterKey(dst, 'updated', updated);

      await this.store.write(into, serializeNote(dst));
      await this.store.remove(from);
      await this.indexAfterWrite(from, into);
      const result: MergeResult = { into, from, movedEntries, skippedDuplicates, aliases };
      return Object.assign(result, omitUndefined({ renamedIds: renamedIds.length ? renamedIds : undefined }));
    });
  }

  /** Marks notes as checked by a review pass (`reviewed: true`). */
  async markReviewed(paths: string[]): Promise<{ reviewed: string[] }> {
    const unique = [...new Set(paths)];
    if (unique.length < 1 || unique.length > 50) throw new UserInputError('Pass 1-50 note paths.');
    unique.forEach(assertNotePath);
    await this.ready();
    return this.store.serialize(async () => {
      const notes = new Map<string, ReturnType<typeof parseNote>>();
      for (const path of unique) {
        const source = await this.store.read(path);
        if (source === null) throw new UserInputError(`No note at "${path}".`);
        notes.set(path, parseNote(source));
      }
      for (const [path, note] of notes) {
        if (readFrontmatter(note, { title: defaultTitle(path), category: '' }).reviewed) continue;
        setFrontmatterKey(note, 'reviewed', 'true');
        await this.store.write(path, serializeNote(note));
      }
      await this.indexAfterWrite(...unique);
      return { reviewed: unique };
    });
  }

  /** Rebuilds this user's index from the files (re-embedding everything when `full`). */
  async reindex(opts: { full?: boolean } = { full: true }) {
    await this.store.init();
    const t0 = performance.now();
    const res = await this.sync(opts);
    return { ...res, ms: Math.round(performance.now() - t0) };
  }

  /** Re-reads one file into the index (used after external edits). */
  indexPath(path: string): Promise<IndexResult> {
    return this.store.serialize(() => this.indexer.indexFile(path));
  }

  /** Removes all of the user's notes and index rows. */
  async deleteAll(): Promise<void> {
    await this.store.serialize(() => deleteUserData(this.rt.db, this.store, this.userId));
    this.synced = null;
  }

  /** Entries of a note, for tests and tooling. */
  async entries(path: string) {
    const { content } = await this.read(path);
    return listEntries(parseNote(content));
  }

  /** Every entry id the user's notes use, so a new id is unique across notes (`basedOn` refers to bare ids). */
  private async usedEntryIds(): Promise<string[]> {
    const res = await this.rt.db.query<{ entry_key: string }>(
      `SELECT DISTINCT e.entry_key FROM entries e JOIN notes n ON n.id = e.note_id WHERE n.user_id = $1`,
      [this.userId],
    );
    return res.rows.map(r => r.entry_key);
  }

  /** `{ path, affectedEntries, warning? }`: the entries whose `basedOn` names one of `ids`. */
  private async withDependents(path: string, ids: string[]): Promise<EntryChangeResult> {
    const affectedEntries = await this.dependentsOf(ids);
    const result: EntryChangeResult = { path, affectedEntries };
    return Object.assign(
      result,
      omitUndefined({ warning: affectedEntries.length ? dependentsWarning(affectedEntries.length) : undefined }),
    );
  }

  /** Non-expired entries (in any note) whose `basedOn` lists one of `ids`. */
  async dependentsOf(ids: string[]): Promise<DependentEntry[]> {
    if (ids.length === 0) return [];
    const res = await this.rt.db.query<{ path: string; id: string; text: string; based_on: string[] }>(
      `SELECT n.path, e.entry_key AS id, e.text, e.based_on
       FROM entries e JOIN notes n ON n.id = e.note_id
       WHERE n.user_id = $1 AND e.based_on && $2::text[] AND e.expired_on IS NULL AND n.expired_on IS NULL
       ORDER BY n.path, e.id`,
      [this.userId, ids],
    );
    const wanted = new Set(ids);
    return res.rows.map(r => ({
      path: r.path,
      id: r.id,
      text: r.text,
      basedOn: r.based_on.filter(b => wanted.has(b)),
    }));
  }

  /** Headers for search hits, in rank order, with score and matchedBy; the filter drops the rest. */
  private async rankedHeaders(hits: SearchHit[], filter: HeaderFilter): Promise<NoteHeader[]> {
    if (hits.length === 0) return [];
    const headers = await fetchHeaders(this.rt.db, this.userId, { ...filter, paths: hits.map(h => h.path) });
    const byPath = new Map(headers.map(h => [h.path, h]));
    return hits.flatMap(h => {
      const header = byPath.get(h.path);
      return header ? [{ ...header, score: h.score, matchedBy: h.matchedBy }] : [];
    });
  }

  private async mutate(
    path: string,
    what: string,
    opts: WriteOptions,
    /** Edits the note in place; returning `'remove'` deletes the file instead of writing it. */
    fn: (note: ReturnType<typeof parseNote>) => 'write' | 'remove' | void,
  ) {
    assertNotePath(path);
    await this.ready();
    return this.store.serialize(async () => {
      const source = await this.store.read(path);
      if (source === null) throw new UserInputError(`No note at "${path}".`);
      const note = parseNote(source);
      if (fn(note) === 'remove') {
        await this.store.remove(path);
      } else {
        const { updated } = readFrontmatter(note, { title: defaultTitle(path), category: categoryOf(path) });
        setFrontmatterKey(note, 'updated', laterDate(updated, opts.today ?? utcToday()));
        await this.store.write(path, serializeNote(note));
      }
      await this.indexAfterWrite(path);
      return { path };
    });
  }

  /** `<category>/<slug>.md`, suffixed `-2`, `-3`... if that file already exists. */
  private async freshPath(category: string, subject: string): Promise<string> {
    const cat = slugify(category);
    const slug = slugify(subject);
    for (let n = 1; ; n++) {
      const path = `${cat}/${slug}${n > 1 ? `-${n}` : ''}.md`;
      if (!(await this.store.exists(path))) return path;
    }
  }
}

export { ENTRY_TYPES };
export type { ExpiryCandidate };

/** A `change` entry must say how to roll it back, so the rollback is never lost. */
function assertUndo(type: string, text: string): void {
  if (type === 'change' && !hasUndo(text))
    throw new UserInputError(
      'A "change" entry needs a rollback: pass `undo` (the command, script path or steps that revert it), or ' +
        '"none: <why>" when it cannot be undone.',
    );
}
