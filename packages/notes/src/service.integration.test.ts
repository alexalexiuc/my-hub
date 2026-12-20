import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from './db';
import { FakeProvider } from './embeddings';
import { NotesRuntime, createNotesRuntime } from './service';

/** Needs Postgres with pgvector, pg_trgm and unaccent: NOTES_TEST_DATABASE_URL=postgres://user:pass@host/db */
const url = process.env.NOTES_TEST_DATABASE_URL;
// CI provides the database: a missing URL there is a broken pipeline, not a reason to skip silently.
if (!url && process.env.CI) throw new Error('NOTES_TEST_DATABASE_URL is not set in CI (check turbo.json env).');

describe.skipIf(!url)('NotesService (integration, FakeProvider)', () => {
  let root: string;
  let rt: NotesRuntime;
  const schema = `notes_test_${process.pid}`;
  const user = 'user-a';
  const svc = () => rt.forUser(user);

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'notes-it-'));
    const db = await createDb({ connectionString: url!, schema });
    rt = await createNotesRuntime({ db, embedder: new FakeProvider(64), root });
  });

  afterAll(async () => {
    await rt.db.query(`DROP SCHEMA ${schema} CASCADE`);
    await rt.close();
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await svc().deleteAll();
    await rt.forUser('user-b').deleteAll();
  });

  const remember = (subject: string, text: string, extra: Record<string, unknown> = {}) =>
    svc().remember({ subject, text, type: 'fact', date: '2026-11-21', category: 'services', ...extra });

  it('lists categories with counts and flags a newly created category on remember', async () => {
    expect(await svc().categories()).toEqual([]);
    const first = await remember('Carpet cleaning', 'CleanPro');
    expect(first).toMatchObject({ created: true, newCategory: true, existingCategories: [] });
    const append = await remember('Carpet cleaning', 'again');
    expect(append).not.toHaveProperty('newCategory');
    expect(append).not.toHaveProperty('existingCategories');
    await remember('Barber', 'Figaro');
    const home = await remember('Detergent', 'Ariel', { category: 'home' });
    expect(home).toMatchObject({ newCategory: true, existingCategories: ['services'] });
    expect(await remember('Soap', 'Dove', { category: 'home' })).not.toHaveProperty('newCategory');
    expect(await svc().categories()).toEqual([
      { name: 'home', notes: 2 },
      { name: 'services', notes: 2 },
    ]);
  });

  it('requires a rollback on change entries and stores it as an Undo: clause', async () => {
    await expect(
      remember('Backup timer', 'Moved restic to 03:00', { type: 'change', category: 'system' }),
    ).rejects.toThrow(/needs a rollback/);
    const r = await remember('Backup timer', 'Moved restic to 03:00', {
      type: 'change',
      category: 'system',
      undo: 'scripts/backup-timer.sh revert',
    });
    expect(r.path).toBe('system/backup-timer.md');
    const { content: created } = await svc().read(r.path);
    const [entry] = created.match(/^- .*$/m) ?? [];
    expect(entry).toContain('[change] Moved restic to 03:00 Undo: scripts/backup-timer.sh revert');

    // A text that already says Undo: is accepted as is; other types need none.
    await remember('Backup timer', 'Retention 7 daily. Undo: restic forget policy back to 14', { type: 'change' });
    await remember('Backup timer', 'Chose restic over borg for S3 support', { type: 'decision' });

    // Editing keeps the rule: a change cannot lose its Undo:, and `undo` replaces the old clause.
    await expect(svc().editEntry(r.path, r.entryId, { text: 'Moved restic to 04:00' })).rejects.toThrow(
      /needs a rollback/,
    );
    await svc().editEntry(r.path, r.entryId, { undo: 'systemctl --user revert backup.timer' });
    const { content } = await svc().read(r.path);
    expect(content).toContain('Moved restic to 03:00 Undo: systemctl --user revert backup.timer');
    expect(content).not.toContain('backup-timer.sh revert');

    // Turning a plain fact into a change needs a rollback too.
    const f = await remember('Router', 'Set DHCP lease to 24h', { category: 'system' });
    await expect(svc().editEntry(f.path, f.entryId, { type: 'change' })).rejects.toThrow(/needs a rollback/);
    await svc().editEntry(f.path, f.entryId, { type: 'change', undo: 'set lease back to 12h in the router UI' });
  });

  it('creates a note on first remember and appends on the second', async () => {
    const first = await remember('Carpet cleaning', 'CleanPro, 069xxxxxx', {
      aliases: ['covoare', 'химчистка ковров'],
    });
    expect(first).toMatchObject({ status: 'saved', created: true, path: 'services/carpet-cleaning.md' });

    const second = await remember('carpet cleaning', '450 MDL for 3 rugs', { type: 'price' });
    expect(second).toMatchObject({ status: 'saved', created: false, path: 'services/carpet-cleaning.md' });

    const entries = await svc().entries('services/carpet-cleaning.md');
    expect(entries.map(e => e.type)).toEqual(['fact', 'price']);

    const file = await readFile(join(root, user, 'services/carpet-cleaning.md'), 'utf8');
    expect(file).toMatch(/^---\ntitle: Carpet cleaning\ncategory: services\n/);
    expect(file).toContain('aliases: [covoare, химчистка ковров]');
  });

  it('appends when the subject equals an existing title exactly', async () => {
    await remember('Carpet cleaning', 'CleanPro');
    const res = await remember('CARPET CLEANING', 'second visit was fine');
    expect(res).toMatchObject({ created: false, path: 'services/carpet-cleaning.md', matchedBy: 'name' });
    expect(await svc().entries('services/carpet-cleaning.md')).toHaveLength(2);
  });

  it('appends when the subject equals an alias, ignoring case and accents', async () => {
    await remember('Carpet cleaning', 'CleanPro', { aliases: ['Curățare covoare'] });
    const res = await remember('curatare COVOARE', 'second visit was fine');
    expect(res).toMatchObject({ created: false, path: 'services/carpet-cleaning.md', matchedBy: 'name' });
  });

  it('finds notes by exact words, by typo and by alias', async () => {
    await remember('Carpet cleaning', 'CleanPro, 069xxxxxx, picked up from the flat', { aliases: ['rug cleaning'] });
    await remember('Washing detergent', 'Ariel powder smells great', { category: 'home' });

    const exact = await svc().search({ queries: ['CleanPro'] });
    expect(exact.hits[0]?.path).toBe('services/carpet-cleaning.md');
    expect(exact.hits[0]?.entries[0]?.text).toContain('CleanPro');

    const typo = await svc().search({ queries: ['clenpro'] });
    expect(typo.hits[0]?.path).toBe('services/carpet-cleaning.md');
    expect(typo.hits[0]?.matchedBy).toContain('trgm');

    const alias = await svc().search({ queries: ['rug cleaning'] });
    expect(alias.hits[0]?.path).toBe('services/carpet-cleaning.md');

    // The vector legs always return nearest neighbours, so check the category filter on lexical legs only.
    const lexical = { vec: false, namesVec: false };
    expect((await svc().search({ queries: ['ariel'], category: 'services', legs: lexical })).hits).toHaveLength(0);
    expect((await svc().search({ queries: ['ariel'], category: 'home', legs: lexical })).hits[0]?.path).toBe(
      'home/washing-detergent.md',
    );
  });

  describe('English full-text search', () => {
    const seed = async () => {
      await remember(
        'Miele dryer fragrance voucher',
        'Code ABC123: 1 free dryer fragrance flacon for Miele tumble dryers, redeem at miele.ro/voucher',
        { category: 'home' },
      );
      await remember('Dryer repair', 'The dryer drum belt was replaced for 300 MDL', { category: 'home' });
      await remember('Washer', 'We have the washer for the flat, the manual is in the drawer', { category: 'home' });
      await remember('Tickets', 'Do we have the tickets for the concert? Ask for the date', { category: 'home' });
    };
    const lexical = { vec: false, namesVec: false, trgm: false, namesTrgm: false };

    it('ranks the voucher note first for "voucher for the dryer"', async () => {
      await seed();
      const res = await svc().search({ queries: ['voucher for the dryer'], legs: lexical });
      expect(res.hits[0]?.path).toBe('home/miele-dryer-fragrance-voucher.md');
    });

    it('stems plurals and ignores stopwords when browsing "vouchers I have"', async () => {
      await seed();
      const res = await svc().browse({ queries: ['vouchers I have'] });
      expect(res[0]?.path).toBe('home/miele-dryer-fragrance-voucher.md');
      const fts = await svc().search({ queries: ['vouchers I have'], legs: lexical });
      // "have" is a stopword: it must not pull in every note that merely contains it.
      expect(fts.hits.map(h => h.path)).not.toContain('home/washer.md');
      expect(fts.hits.map(h => h.path)).not.toContain('home/tickets.md');
    });

    it('returns nothing, without an error, for a stopword-only query', async () => {
      await seed();
      const res = await svc().search({ queries: ['the and for'], legs: lexical });
      expect(res.hits).toEqual([]);
    });
  });

  it('reports timings and honours the leg switches', async () => {
    await remember('Carpet cleaning', 'CleanPro');
    const res = await svc().search({ queries: ['cleanpro'], legs: { vec: false, namesVec: false } });
    expect(res.timings.totalMs).toBeGreaterThan(0);
    expect(res.timings.embedMs).toBe(0);
    expect(res.hits[0]?.matchedBy).not.toContain('vec');
  });

  it('edits and deletes a single entry', async () => {
    const r = await remember('Carpet cleaning', 'CleanPro, 450 MDL');
    await svc().editEntry(r.path, r.entryId, { text: 'CleanPro, 500 MDL', type: 'price' });
    expect((await svc().entries(r.path))[0]).toMatchObject({ text: 'CleanPro, 500 MDL', type: 'price' });
    expect((await svc().search({ queries: ['500'] })).hits[0]?.entries[0]?.text).toContain('500');
    expect((await svc().search({ queries: ['450'], legs: { vec: false, namesVec: false } })).hits).toHaveLength(0);

    const second = await remember('Carpet cleaning', 'second');
    expect(await svc().deleteEntry(r.path, second.entryId)).toEqual({
      path: r.path,
      affectedEntries: [],
      noteDeleted: false,
    });
    expect(await svc().entries(r.path)).toHaveLength(1);
    await expect(svc().deleteEntry(r.path, second.entryId)).rejects.toThrow(/No entry/);
    await expect(svc().editEntry(r.path, r.entryId, {})).rejects.toThrow(/Pass text, type, expiresWhen and\/or undo/);
  });

  it('deletes a note together with its last entry', async () => {
    const r = await remember('Carpet cleaning', 'CleanPro');
    expect(await svc().deleteEntry(r.path, r.entryId)).toEqual({
      path: r.path,
      affectedEntries: [],
      noteDeleted: true,
    });
    await expect(svc().read(r.path)).rejects.toThrow(/No note/);
    expect((await svc().browse()).map(n => n.path)).not.toContain(r.path);
  });

  it('keeps a note with free text when its last entry is deleted', async () => {
    await mkdir(join(root, user, 'home'), { recursive: true });
    await writeFile(
      join(root, user, 'home/boiler.md'),
      '# Boiler\n\nVaillant, serviced yearly.\n\n- 2026-01-01 [fact] x ^ab12\n',
    );
    await svc().reindex();
    expect(await svc().deleteEntry('home/boiler.md', 'ab12')).toMatchObject({ noteDeleted: false });
    expect((await svc().read('home/boiler.md')).content).toContain('Vaillant');
  });

  it('matches a subject with quotes and backslashes on the next remember', async () => {
    const subject = 'Restaurant "La Placinte" \\ centru';
    const a = await remember(subject, 'good placinte');
    const b = await remember(subject, 'second visit');
    expect(b).toMatchObject({ created: false, path: a.path, matchedBy: 'name' });
  });

  it('collapses newlines in subjects, aliases and tags so the frontmatter stays intact', async () => {
    const r = await remember('Acme\n---', 'x', { aliases: ['other\nname'], tags: ['a\nb'] });
    const { content } = await svc().read(r.path);
    expect(content).toMatch(/^---\ntitle: Acme ---\n/);
    expect(content).toContain('aliases: [other name]');
    expect(content).toContain('reviewed: false');
    const [header] = await svc().browse({ unreviewedOnly: true });
    expect(header).toMatchObject({ title: 'Acme ---', aliases: ['other name'], reviewed: false });
    expect(await remember('Acme ---', 'y')).toMatchObject({ created: false, path: r.path });
  });

  it('never moves `updated` backwards and stamps edits with the given local date', async () => {
    const r = await remember('Carpet cleaning', 'today', { date: '2026-11-21' });
    await remember('Carpet cleaning', 'back-dated', { date: '2025-03-01' });
    expect((await svc().read(r.path)).content).toContain('updated: 2026-11-21\n');

    await svc().addAlias(r.path, 'covoare', { today: '2026-12-01' });
    expect((await svc().read(r.path)).content).toContain('updated: 2026-12-01\n');
    await svc().editEntry(r.path, r.entryId, { text: 'edited' }, { today: '2026-11-30' });
    expect((await svc().read(r.path)).content).toContain('updated: 2026-12-01\n');
  });

  it('files a folder-less explicit path under misc', async () => {
    const r = await remember('Plumber', 'Ion, 069xxxxxx', { path: 'plumber.md' });
    expect(r).toMatchObject({ created: true, path: 'plumber.md' });
    expect((await svc().read('plumber.md')).content).toContain('category: misc\n');
    expect((await svc().browse()).find(n => n.path === 'plumber.md')?.category).toBe('misc');
  });

  describe('when indexing fails after the write', () => {
    afterEach(() => vi.restoreAllMocks());

    const failNextEmbed = () =>
      vi.spyOn(rt.embedder, 'embedPassages').mockRejectedValueOnce(new Error('embedder timed out'));

    it('reports the write as saved and does not create a duplicate on retry', async () => {
      failNextEmbed();
      const first = await remember('Plumber', 'Ion, 069xxxxxx');
      expect(first).toMatchObject({ status: 'saved', created: true });
      // Nothing half-written: the note row is absent until the re-sync.
      const rows = await rt.db.query('SELECT 1 FROM notes WHERE user_id = $1 AND path = $2', [user, first.path]);
      expect(rows.rowCount).toBe(0);

      const retry = await remember('Plumber', 'Ion, 069xxxxxx');
      expect(retry).toMatchObject({ created: false, path: first.path, matchedBy: 'name' });
      expect((await svc().search({ queries: ['plumber'] })).hits[0]?.path).toBe(first.path);
    });

    it('keeps the old hash so the next sync re-indexes an edited note', async () => {
      const r = await remember('Carpet cleaning', 'CleanPro, 450 MDL');
      failNextEmbed();
      await svc().editEntry(r.path, r.entryId, { text: 'CleanPro, 500 MDL' });
      const { hits } = await svc().search({ queries: ['500'], legs: { vec: false, namesVec: false } });
      expect(hits[0]?.entries[0]?.text).toContain('500 MDL');
    });
  });

  it('adds an alias without duplicating it', async () => {
    const r = await remember('Carpet cleaning', 'CleanPro');
    await svc().addAlias(r.path, 'covoare');
    const again = await svc().addAlias(r.path, 'Covoare');
    expect(again.aliases).toEqual(['covoare']);
    expect((await svc().search({ queries: ['covoare'] })).hits[0]?.path).toBe(r.path);
  });

  it('creates a second, unreviewed note for a near name instead of guessing', async () => {
    const a = await remember('Engine oil castrol', 'a', { category: 'car' });
    const b = await remember('Engine oil mobil', 'b', { category: 'car' });
    expect(a).toMatchObject({ created: true, matchedBy: null });
    expect(b).toMatchObject({ created: true, path: 'car/engine-oil-mobil.md', matchedBy: null });
    const file = await readFile(join(root, user, 'car/engine-oil-mobil.md'), 'utf8');
    expect(file).toContain('updated: 2026-11-21\nreviewed: false\n');
    expect((await svc().browse({ unreviewedOnly: true })).map(n => n.path)).toEqual([
      'car/engine-oil-castrol.md',
      'car/engine-oil-mobil.md',
    ]);
  });

  it('writes to an explicit path, creating it when missing', async () => {
    await remember('Castrol edge', 'a', { category: 'car' });
    const forced = await svc().remember({ subject: 'Anything', text: 'c', type: 'fact', path: 'car/castrol-edge.md' });
    expect(forced).toMatchObject({ created: false, path: 'car/castrol-edge.md', matchedBy: 'path' });
    const made = await svc().remember({ subject: 'Fresh', text: 'c', type: 'fact', path: 'car/fresh.md' });
    expect(made).toMatchObject({ created: true, matchedBy: null });
  });

  it('browses headers with filters and ranks them by query', async () => {
    await remember('Carpet cleaning', 'CleanPro, 069xxxxxx', {
      aliases: ['rug cleaning'],
      tags: ['home'],
      date: '2026-10-01',
    });
    await remember('Barber', 'Figaro', { date: '2026-11-20' });
    await remember('Washing detergent', 'Ariel powder', { category: 'home', date: '2026-11-21' });
    await svc().markReviewed(['services/carpet-cleaning.md']);

    const all = await svc().browse();
    expect(all.map(n => n.path)).toEqual([
      'home/washing-detergent.md',
      'services/barber.md',
      'services/carpet-cleaning.md',
    ]);
    expect(all[2]).toMatchObject({
      title: 'Carpet cleaning',
      category: 'services',
      aliases: ['rug cleaning'],
      tags: ['home'],
      entryCount: 1,
      updated: '2026-10-01',
      firstLine: 'CleanPro, 069xxxxxx',
      reviewed: true,
    });
    expect(all[0]).toMatchObject({ reviewed: false });

    expect((await svc().browse({ category: 'services' })).map(n => n.title)).toEqual(['Barber', 'Carpet cleaning']);
    expect((await svc().browse({ tag: 'HOME' })).map(n => n.title)).toEqual(['Carpet cleaning']);
    expect((await svc().browse({ updatedSince: '2026-11-01' })).map(n => n.title)).toEqual([
      'Washing detergent',
      'Barber',
    ]);
    expect((await svc().browse({ unreviewedOnly: true })).map(n => n.title)).toEqual(['Washing detergent', 'Barber']);
    expect(await svc().browse({ limit: 1 })).toHaveLength(1);

    const ranked = await svc().browse({ queries: ['CleanPro', 'rug cleaning'], limit: 3 });
    expect(ranked[0]).toMatchObject({ path: 'services/carpet-cleaning.md' });
    expect(ranked[0]!.score).toBeGreaterThan(0);
    expect(ranked[0]!.matchedBy?.length).toBeGreaterThan(0);
    const rankedFiltered = await svc().browse({ queries: ['CleanPro', 'Ariel'], unreviewedOnly: true });
    expect(rankedFiltered.map(n => n.path)).not.toContain('services/carpet-cleaning.md');
  });

  it('falls back to the first body line for the header of an entry-less note', async () => {
    await svc().reindex();
    await mkdir(join(root, user, 'home'), { recursive: true });
    await writeFile(
      join(root, user, 'home/vacuum.md'),
      '---\ntitle: Vacuum\ncategory: home\n---\n\nRoborock S8 works well.\nMore.\n',
    );
    await svc().reindex();
    const [header] = await svc().browse();
    expect(header).toMatchObject({
      entryCount: 0,
      firstLine: 'Roborock S8 works well.',
      updated: null,
      reviewed: true,
    });
  });

  it('queues unreviewed notes with similar existing notes and empties after markReviewed', async () => {
    await remember('Engine oil castrol', 'a', { category: 'car' });
    await svc().markReviewed(['car/engine-oil-castrol.md']);
    await remember('Engine oil mobil', 'b', { category: 'car', aliases: ['motor oil mobil'] });

    const queue = await svc().reviewQueue({ limit: 10, suggestions: 5 });
    expect(queue.remaining).toBe(0);
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0]!.note.path).toBe('car/engine-oil-mobil.md');
    const { similar } = queue.items[0]!;
    expect(similar.map(n => n.path)).toContain('car/engine-oil-castrol.md');
    expect(similar.map(n => n.path)).not.toContain('car/engine-oil-mobil.md');
    expect(similar[0]!.score).toBeGreaterThan(0);

    expect(await svc().markReviewed(['car/engine-oil-mobil.md'])).toEqual({ reviewed: ['car/engine-oil-mobil.md'] });
    expect((await svc().reviewQueue()).items).toHaveLength(0);
    await expect(svc().markReviewed(['car/missing.md'])).rejects.toThrow(/No note at/);
    await expect(svc().markReviewed([])).rejects.toThrow(/1-50/);
  });

  it('pages the review queue and reports what remains', async () => {
    await remember('Alpha', 'a');
    await remember('Beta', 'b');
    await remember('Gamma', 'c');
    const page = await svc().reviewQueue({ limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.remaining).toBe(1);
  });

  it('merges a note into another', async () => {
    await remember('Engine oil castrol', 'castrol 5W-30', { category: 'car', date: '2026-01-01', tags: ['car'] });
    await remember('Engine oil mobil', 'mobil 0W-40', {
      category: 'car',
      date: '2026-06-01',
      type: 'price',
      aliases: ['Motor oil', 'engine oil castrol'],
      tags: ['Car', 'oil'],
    });
    const from = 'car/engine-oil-mobil.md';
    const into = 'car/engine-oil-castrol.md';

    const res = await svc().merge(from, into);
    expect(res).toMatchObject({ into, from, movedEntries: 1, aliases: ['Engine oil mobil', 'Motor oil'] });

    const entries = await svc().entries(into);
    expect(entries.map(e => [e.date, e.type, e.text])).toEqual([
      ['2026-01-01', 'fact', 'castrol 5W-30'],
      ['2026-06-01', 'price', 'mobil 0W-40'],
    ]);
    const file = await readFile(join(root, user, into), 'utf8');
    expect(file).toContain('tags: [car, oil]');
    expect(file).toContain('updated: 2026-06-01');
    expect(file).toContain('reviewed: false');
    await expect(svc().read(from)).rejects.toThrow(/No note at/);
    const rows = await rt.db.query('SELECT 1 FROM notes WHERE user_id = $1 AND path = $2', [user, from]);
    expect(rows.rowCount).toBe(0);
    expect((await svc().browse()).map(n => n.path)).toEqual([into]);
    expect((await svc().search({ queries: ['mobil'] })).hits[0]?.path).toBe(into);

    await expect(svc().merge(into, into)).rejects.toThrow(/itself/);
    await expect(svc().merge('car/none.md', into)).rejects.toThrow(/No note at/);
  });

  describe('merge keeps entry ids', () => {
    it('keeps the original ids, so ids taken from search before the merge still work', async () => {
      const a = await remember('Engine oil castrol', 'castrol 5W-30', { category: 'car' });
      const b = await remember('Engine oil mobil', 'mobil 0W-40', { category: 'car', type: 'price' });
      const c = await remember('Engine oil mobil', 'changed at 120,000 km', {
        category: 'car',
        basedOn: [b.entryId],
        expiresWhen: 'car sold',
      });
      const res = await svc().merge(b.path, a.path);
      expect(res).toMatchObject({ movedEntries: 2, skippedDuplicates: 0 });
      expect(res).not.toHaveProperty('renamedIds');
      const entries = await svc().entries(a.path);
      expect(entries.map(e => e.id)).toEqual([a.entryId, b.entryId, c.entryId]);
      expect(entries[2]).toMatchObject({ basedOn: [b.entryId], expiresWhen: 'car sold' });
      // The pre-merge id is directly usable on the merged note, and provenance still resolves.
      const edit = await svc().editEntry(a.path, b.entryId, { text: 'mobil 0W-40, 5 L' });
      expect(edit.affectedEntries).toEqual([
        { path: a.path, id: c.entryId, text: 'changed at 120,000 km', basedOn: [b.entryId] },
      ]);
    });

    it('gives a new id only when the target already uses the same one', async () => {
      await mkdir(join(root, user, 'car'), { recursive: true });
      await writeFile(join(root, user, 'car/a.md'), '---\ntitle: A\n---\n- 2026-01-01 [fact] one ^ab12\n');
      await writeFile(
        join(root, user, 'car/b.md'),
        '---\ntitle: B\n---\n- 2026-01-02 [fact] two ^ab12\n- 2026-01-03 [fact] three ^cd34\n',
      );
      await svc().reindex();
      const res = await svc().merge('car/b.md', 'car/a.md');
      expect(res.renamedIds).toHaveLength(1);
      expect(res.renamedIds![0]!.from).toBe('ab12');
      const ids = (await svc().entries('car/a.md')).map(e => e.id);
      expect(ids).toEqual(['ab12', res.renamedIds![0]!.to, 'cd34']);
    });

    it('skips entries whose text the target already has and reports how many', async () => {
      const a = await remember('Barber', 'Figaro, 150 MDL', { category: 'services' });
      await remember('Barbershop', 'Figaro, 150 MDL', { category: 'services' });
      await remember('Barbershop', 'Open on Sundays', { category: 'services' });
      const res = await svc().merge('services/barbershop.md', a.path);
      expect(res).toMatchObject({ movedEntries: 1, skippedDuplicates: 1 });
      expect((await svc().entries(a.path)).map(e => e.text)).toEqual(['Figaro, 150 MDL', 'Open on Sundays']);
    });
  });

  describe('move', () => {
    it('moves a note to another category keeping ids, aliases, tags, expiry and embeddings', async () => {
      const r = await remember('Battery charger', 'Einhell CE-BC 4 M', {
        category: 'car',
        tags: ['car', 'motorbike'],
        aliases: ['Einhell charger'],
        noteExpiresWhen: 'charger sold',
      });
      const dep = await remember('Motorbike battery', 'charge in 12V M mode', {
        category: 'moto',
        basedOn: [r.entryId],
      });
      const before = await rt.db.query(
        'SELECT e.id FROM entries e JOIN notes n ON n.id = e.note_id WHERE n.path = $1',
        [r.path],
      );
      const res = await svc().move(r.path, 'Tools');
      expect(res).toEqual({
        from: 'car/battery-charger.md',
        to: 'tools/battery-charger.md',
        category: 'tools',
        newCategory: true,
        removedCategory: 'car',
      });
      const file = await readFile(join(root, user, res.to), 'utf8');
      expect(file).toContain('category: tools');
      expect(file).toContain('tags: [car, motorbike]');
      expect(file).toContain('aliases: [Einhell charger]');
      expect(file).toContain('expires: charger sold');
      expect((await svc().entries(res.to))[0]!.id).toBe(r.entryId);
      // Same entry rows (renamed in place, not re-embedded).
      const after = await rt.db.query('SELECT e.id FROM entries e JOIN notes n ON n.id = e.note_id WHERE n.path = $1', [
        res.to,
      ]);
      expect(after.rows).toEqual(before.rows);
      await expect(svc().read(r.path)).rejects.toThrow(/No note/);
      expect((await svc().categories()).map(c => c.name).sort()).toEqual(['moto', 'tools']);
      expect((await svc().search({ queries: ['einhell'] })).hits[0]?.path).toBe(res.to);
      // basedOn still points at the moved entry.
      const del = await svc().deleteEntry(dep.path, dep.entryId);
      expect(del.affectedEntries).toEqual([]);
      const edit = await svc().editEntry(res.to, r.entryId, { text: 'Einhell CE-BC 4 M, 4 A' });
      expect(edit.affectedEntries).toEqual([]);
    });

    it('returns dependents of a moved entry under the new path', async () => {
      const src = await remember('Charger', 'max 4 A', { category: 'car' });
      const dep = await remember('Charger', 'so a 40 Ah battery takes ~10 h', {
        category: 'car',
        basedOn: [src.entryId],
      });
      const { to } = await svc().move(src.path, 'tools');
      const res = await svc().deleteEntry(to, src.entryId);
      expect(res.affectedEntries).toEqual([
        { path: to, id: dep.entryId, text: 'so a 40 Ah battery takes ~10 h', basedOn: [src.entryId] },
      ]);
      expect(res.warning).toMatch(/based on this one/);
    });

    it('refuses to overwrite an existing note or move into the same category', async () => {
      const a = await remember('Charger', 'x', { category: 'car' });
      await remember('Charger', 'y', { path: 'tools/charger.md' });
      await expect(svc().move(a.path, 'tools')).rejects.toThrow(/already exists/);
      await expect(svc().move(a.path, 'car')).rejects.toThrow(/already in/);
    });
  });

  describe('aliases and tags', () => {
    it('removes an alias and a tag', async () => {
      const r = await remember('MICB card', 'World Elite', {
        category: 'finance',
        aliases: ['Cashback', 'promos'],
        tags: ['micb', 'cashback'],
      });
      expect(await svc().removeAlias(r.path, 'cashback')).toEqual({ path: r.path, aliases: ['promos'] });
      expect(await svc().removeTag(r.path, '#Cashback')).toEqual({ path: r.path, tags: ['micb'] });
      await expect(svc().removeAlias(r.path, 'cashback')).rejects.toThrow(/has no alias/);
      expect((await remember('cashback', 'new note')).created).toBe(true);
    });

    it('does not let two notes claim the same name', async () => {
      const card = await remember('MICB card', 'World Elite', { category: 'finance', aliases: ['card benefits'] });
      const perks = await remember('Card perks', '3% on flowers', {
        category: 'finance',
        aliases: ['Card Benefits', 'promos', 'MICB card'],
      });
      expect(perks.skippedAliases).toEqual([
        { alias: 'Card Benefits', ownedBy: card.path },
        { alias: 'MICB card', ownedBy: card.path },
      ]);
      expect(await svc().read(perks.path)).toMatchObject({ content: expect.stringContaining('aliases: [promos]') });
      await expect(svc().addAlias(perks.path, 'card benefits')).rejects.toThrow(/already names finance\/micb-card.md/);
      // Re-adding a note's own alias is fine.
      expect((await svc().addAlias(card.path, 'card benefits')).aliases).toEqual(['card benefits']);
      expect(await remember('Card perks', 'more', { aliases: ['promos'] })).not.toHaveProperty('skippedAliases');
    });
  });

  describe('expiry', () => {
    const today = '2026-11-28';

    async function seed() {
      const pc = await remember('Home server mini PC', 'Candidate: NUC8 i5, 3,500 MDL', {
        category: 'home',
        noteExpiresWhen: 'Alex buys a mini PC',
      });
      const voucher = await remember('Miele dryer voucher', 'Code 0001: free fragrance flacon', {
        category: 'home',
        expiresWhen: 'voucher used or after 2026-12-31',
      });
      const car = await remember('Toyota RAV4', 'Winter tyres: Nokian', { category: 'car', expiresWhen: 'car sold' });
      return { pc, voucher, car };
    }

    it('stores conditions in the entry line and the frontmatter', async () => {
      const { pc, voucher } = await seed();
      expect((await svc().read(pc.path)).content).toContain('expires: Alex buys a mini PC');
      expect((await svc().read(voucher.path)).content).toContain(
        `[expires:: voucher used or after 2026-12-31] ^${voucher.entryId}`,
      );
      const hit = (await svc().search({ queries: ['dryer voucher'] })).hits[0]!;
      expect(hit.entries[0]).toMatchObject({ expiresWhen: 'voucher used or after 2026-12-31' });
      expect((await svc().browse({ category: 'home' })).find(h => h.path === pc.path)).toMatchObject({
        expiresWhen: 'Alex buys a mini PC',
      });
    });

    it('returns the closest conditions as candidates, without a threshold or a verdict', async () => {
      const { pc, car } = await seed();
      const matches = await svc().checkExpiry('I bought a mini PC');
      expect(matches[0]).toEqual({
        path: pc.path,
        title: 'Home server mini PC',
        condition: 'Alex buys a mini PC',
        similarity: expect.any(Number),
      });
      // Every active condition is a candidate; judging them is the caller's job.
      expect(matches).toHaveLength(3);
      expect(matches[0]).not.toHaveProperty('matchedBy');

      const sold = await svc().checkExpiry('sold the car', { limit: 1 });
      expect(sold.map(m => [m.path, m.entryId, m.text])).toEqual([[car.path, car.entryId, 'Winter tyres: Nokian']]);
    });

    it('does not decide anything from dates in a condition', async () => {
      const { voucher } = await seed();
      const late = await svc().checkExpiry('went for a walk');
      expect(late.find(m => m.entryId === voucher.entryId)).toMatchObject({
        condition: 'voucher used or after 2026-12-31',
      });
      expect(late[0]).not.toHaveProperty('dueDate');
    });

    it('hides expired notes and entries by default and shows them with includeExpired', async () => {
      const { pc, voucher } = await seed();
      const kept = await remember('Miele dryer voucher', 'Delivery only in Romania', { category: 'home' });
      expect(await svc().expire(pc.path, undefined, 'bought a NUC', { today })).toMatchObject({
        path: pc.path,
        expired: '2026-11-28 bought a NUC',
        affectedEntries: [],
      });
      await svc().expire(voucher.path, voucher.entryId, 'used it', { today });
      expect((await svc().read(pc.path)).content).toContain('expired: 2026-11-28 bought a NUC');
      expect((await svc().read(voucher.path)).content).toContain('[expired:: 2026-11-28 used it]');

      expect((await svc().search({ queries: ['NUC8 mini PC'] })).hits.map(h => h.path)).not.toContain(pc.path);
      expect((await svc().search({ queries: ['NUC8 mini PC'], includeExpired: true })).hits[0]?.path).toBe(pc.path);
      const voucherHit = (await svc().search({ queries: ['Miele voucher fragrance'] })).hits[0]!;
      expect(voucherHit.entries.map(e => e.id)).toEqual([kept.entryId]);

      expect((await svc().browse()).map(h => h.path)).not.toContain(pc.path);
      expect((await svc().browse({ includeExpired: true })).find(h => h.path === pc.path)).toMatchObject({
        expired: '2026-11-28 bought a NUC',
      });
      expect((await svc().browse()).find(h => h.path === voucher.path)).toMatchObject({ entryCount: 1 });

      const recent = (await svc().recent(50)).map(e => e.id);
      expect(recent).not.toContain(pc.entryId);
      expect(recent).not.toContain(voucher.entryId);
      expect((await svc().recent(50, { includeExpired: true })).map(e => e.id)).toContain(voucher.entryId);

      // Resolved conditions no longer match.
      expect((await svc().checkExpiry('I bought a mini PC')).map(m => m.path)).not.toContain(pc.path);
      await expect(svc().expire(pc.path, undefined, 'again', { today })).rejects.toThrow(/already expired/);
      // A new note on the same subject starts fresh instead of appending to the archived one.
      expect((await remember('Home server mini PC', 'Bought: NUC8', { category: 'home' })).path).not.toBe(pc.path);
    });

    it('sets and clears conditions on existing entries and notes', async () => {
      const r = await remember('Ventilation', 'Prana offer 10% off', { category: 'home' });
      await svc().editEntry(r.path, r.entryId, { expiresWhen: 'offer ends 2026-12-15' });
      expect((await svc().entries(r.path))[0]!.expiresWhen).toBe('offer ends 2026-12-15');
      await svc().setExpiry(r.path, undefined, 'ventilation installed');
      const matches = await svc().checkExpiry('ventilation installed');
      expect(matches.find(m => m.entryId === undefined)).toMatchObject({ condition: 'ventilation installed' });
      await svc().setExpiry(r.path, undefined, null);
      await svc().editEntry(r.path, r.entryId, { expiresWhen: null });
      expect((await svc().read(r.path)).content).not.toMatch(/expires/);
      expect((await svc().checkExpiry('offer ends')).map(m => m.path)).not.toContain(r.path);
    });

    it('browses notes with an active condition, whatever their dates', async () => {
      const { pc, voucher, car } = await seed();
      await remember('Dishwasher capsules', 'Fairy 96 pcs: 99.95 RON', {
        category: 'home',
        type: 'price',
        date: '2026-07-01',
      });
      const expiring = async () => (await svc().browse({ expiringOnly: true })).map(n => n.path);
      expect(await expiring()).toEqual([car.path, pc.path, voucher.path]);
      await svc().expire(voucher.path, voucher.entryId, 'used', { today });
      expect(await expiring()).toEqual([car.path, pc.path]);
    });
  });

  describe('corrections and provenance', () => {
    it('returns the entries based on an edited or deleted entry, without blocking the delete', async () => {
      const salary = await remember('Salary', '9,000 EUR/month gross', { category: 'finance' });
      const tax = await remember('Taxes', 'Income tax ~1,080 EUR/month', {
        category: 'finance',
        basedOn: [salary.entryId],
      });
      expect((await svc().read(tax.path)).content).toContain(`[basedOn:: ${salary.entryId}]`);
      const edit = await svc().editEntry(salary.path, salary.entryId, { text: '9,098 EUR/month gross' });
      expect(edit).toMatchObject({
        affectedEntries: [{ path: tax.path, id: tax.entryId, basedOn: [salary.entryId] }],
        warning: expect.stringMatching(/1 other entry was based on this one/),
      });
      const del = await svc().deleteEntry(salary.path, salary.entryId);
      expect(del).toMatchObject({ noteDeleted: true, affectedEntries: [{ id: tax.entryId }] });
      expect(await svc().entries(tax.path)).toHaveLength(1);
    });

    it('gives new entries ids that are unique across notes', async () => {
      const ids = new Set<string>();
      for (let i = 0; i < 30; i++) ids.add((await remember(`Subject ${i % 3}`, `fact ${i}`)).entryId);
      expect(ids.size).toBe(30);
    });
  });

  describe('reference block', () => {
    const RULE = 'Leave pay is the zanzibarian average of the last six months';
    const rows = (path: string) =>
      rt.db.query<{ entry_key: string; text: string }>(
        'SELECT e.entry_key, e.text FROM entries e JOIN notes n ON n.id = e.note_id WHERE n.user_id = $1 AND n.path = $2',
        [user, path],
      );

    it('is stored and read but never indexed or searched', async () => {
      const r = await remember('Vacation', 'Took 5 days in July', { category: 'work' });
      expect(await svc().setReference(r.path, `${RULE}.\nAsk before booking.`, { today: '2026-12-01' })).toEqual({
        path: r.path,
        reference: `${RULE}.\nAsk before booking.`,
      });

      const read = await svc().read(r.path);
      expect(read.reference).toBe(`${RULE}.\nAsk before booking.`);
      expect(read.content).toContain(`> [!reference]\n> ${RULE}.\n> Ask before booking.\n\n- 2026-11-21 [fact]`);
      // No row carries the rule text, so no leg (full text, trigram, vector) can match it.
      expect((await rows(r.path)).rows.map(x => x.entry_key)).toEqual([r.entryId]);
      expect(
        (await svc().search({ queries: ['zanzibarian average'], legs: { vec: false, namesVec: false } })).hits,
      ).toHaveLength(0);

      // ...but the note is flagged wherever Claude meets it.
      expect((await svc().search({ queries: ['July'] })).hits[0]).toMatchObject({ path: r.path, hasReference: true });
      expect((await svc().browse())[0]).toMatchObject({
        path: r.path,
        hasReference: true,
        firstLine: 'Took 5 days in July',
      });
      expect(await remember('Vacation', 'Took 2 days in December')).toMatchObject({ hasReference: true });
      expect(await remember('Carpet cleaning', 'CleanPro')).not.toHaveProperty('hasReference');

      // Hand edits to the block are picked up by a rebuild and still stay out of the index.
      await svc().reindex({ full: true });
      expect((await rows(r.path)).rows.every(x => !x.text.includes('zanzibarian'))).toBe(true);

      expect(await svc().setReference(r.path, null)).toEqual({ path: r.path, reference: null });
      expect((await svc().read(r.path)).content).not.toContain('[!reference]');
      expect((await svc().browse()).find(n => n.path === r.path)).not.toHaveProperty('hasReference');
      await expect(svc().setReference('work/none.md', 'x')).rejects.toThrow(/No note at/);
    });

    it('keeps entries, ids, expiry, delete, move and merge working', async () => {
      const r = await remember('Vacation', 'Took 5 days in July', { category: 'work' });
      await svc().setReference(r.path, RULE);
      await svc().editEntry(r.path, r.entryId, { text: 'Took 4 days in July' });
      await svc().setExpiry(r.path, r.entryId, 'year closed');
      await svc().expire(r.path, r.entryId, 'year closed');
      expect((await svc().entries(r.path))[0]).toMatchObject({ id: r.entryId, text: 'Took 4 days in July' });

      // The last entry going does not delete a note that still has a reference block.
      expect(await svc().deleteEntry(r.path, r.entryId)).toMatchObject({ noteDeleted: false });
      const kept = await remember('Vacation', 'Took 1 day in August');

      const moved = await svc().move(r.path, 'hr');
      expect((await svc().read(moved.to)).reference).toBe(RULE);

      const other = await remember('Leave', 'Carry-over allowed', { category: 'hr' });
      await svc().setReference(other.path, 'Count working days only');
      await svc().merge(other.path, moved.to);
      const merged = await svc().read(moved.to);
      expect(merged.reference).toBe(`${RULE}\n\nCount working days only`);
      expect(merged.content.match(/\[!reference\]/g)).toHaveLength(1);
      expect((await svc().entries(moved.to)).map(e => e.id)).toEqual([kept.entryId, other.entryId]);
      expect((await rows(moved.to)).rows.every(x => !/zanzibarian|working days/.test(x.text))).toBe(true);
    });
  });

  it('rejects unsafe paths', async () => {
    await expect(svc().read('../etc/passwd')).rejects.toThrow(/Invalid note path/);
    await expect(svc().read('a/../../b.md')).rejects.toThrow(/Invalid note path/);
    await expect(svc().read('notes.txt')).rejects.toThrow(/Invalid note path/);
    await expect(svc().read('missing/note.md')).rejects.toThrow(/No note at/);
  });

  it('rebuilds the whole index from the files and picks up manual edits', async () => {
    await remember('Carpet cleaning', 'CleanPro');
    // Edited by hand in Obsidian: new id-less line plus a brand-new file.
    const dir = join(root, user);
    const file = join(dir, 'services/carpet-cleaning.md');
    await writeFile(file, (await readFile(file, 'utf8')) + '- 2026-12-01 [verdict] Handwritten verdict\n');
    await mkdir(join(dir, 'home'), { recursive: true });
    await writeFile(join(dir, 'home/vacuum.md'), '---\ntitle: Vacuum\ncategory: home\n---\nRoborock S8 works well.\n');

    const res = await svc().reindex({ full: true });
    expect(res.files).toBe(2);
    expect((await svc().search({ queries: ['handwritten'] })).hits[0]?.path).toBe('services/carpet-cleaning.md');
    expect((await svc().search({ queries: ['roborock'] })).hits[0]?.path).toBe('home/vacuum.md');
    expect((await svc().browse()).map(n => n.path)).toEqual(['home/vacuum.md', 'services/carpet-cleaning.md']);

    // The file was not rewritten by indexing.
    expect(await readFile(file, 'utf8')).toContain('- 2026-12-01 [verdict] Handwritten verdict\n');
  });

  it('keeps users isolated', async () => {
    await remember('Carpet cleaning', 'CleanPro');
    const other = rt.forUser('user-b');
    expect((await other.search({ queries: ['cleanpro'] })).hits).toHaveLength(0);
    expect(await other.browse()).toHaveLength(0);
    await expect(other.read('services/carpet-cleaning.md')).rejects.toThrow(/No note at/);
  });

  it('lists recent entries newest first', async () => {
    await remember('Carpet cleaning', 'old', { date: '2026-01-01' });
    await remember('Engine oil', 'new', { date: '2026-11-01', category: 'car' });
    const recent = await svc().recent(5);
    expect(recent.map(r => r.text)).toEqual(['new', 'old']);
  });

  it('serialises concurrent writes to one note', async () => {
    await remember('Carpet cleaning', 'first');
    await Promise.all(Array.from({ length: 8 }, (_, i) => remember('Carpet cleaning', `entry ${i}`)));
    expect(await svc().entries('services/carpet-cleaning.md')).toHaveLength(9);
  });
});
