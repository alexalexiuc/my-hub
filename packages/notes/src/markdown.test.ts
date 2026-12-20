import { describe, expect, it } from 'vitest';
import {
  appendEntry,
  bodyText,
  createNoteText,
  hasUndo,
  listEntries,
  newEntryId,
  oneLine,
  parseNote,
  isEmptyNote,
  readFrontmatter,
  readReference,
  withUndo,
  removeEntry,
  replaceEntry,
  serializeNote,
  setFrontmatterKey,
  setFrontmatterList,
  setReference,
} from './markdown';

const SAMPLE = `---
title: Carpet cleaning
category: services
tags: [home, cleaning]
aliases: [rug cleaning, covoare, "curățare covoare", химчистка ковров]
updated: 2026-11-21
custom_key: keep me
---
Short description of the vendor search.
<!-- a comment -->

- 2026-11-21 [contact] CleanPro, 069xxxxxx, picked up from the flat ^k3f9
- 2026-11-21 [price] 450 MDL for 3 rugs #cheap ^p2a1
- 2026-11-28 [verdict] Good result, smell gone, would use again ^v8c4
`;

describe('markdown parser', () => {
  it('round-trips an untouched file exactly', () => {
    expect(serializeNote(parseNote(SAMPLE))).toBe(SAMPLE);
  });

  it.each([
    ['CRLF line endings', SAMPLE.replace(/\n/g, '\r\n')],
    ['no trailing newline', SAMPLE.trimEnd()],
    ['no frontmatter', '- 2026-01-01 [fact] plain ^ab12\n'],
    ['empty file', ''],
    ['odd whitespace and unknown bullets', '---\ntitle: X\n---\n\n\n- not an entry\n  - 2026-01-01 [fact] indented\n'],
  ])('round-trips %s', (_name, text) => {
    expect(serializeNote(parseNote(text))).toBe(text);
  });

  it('parses frontmatter, including quoted and unicode aliases', () => {
    const fm = readFrontmatter(parseNote(SAMPLE), { title: 'x', category: 'y' });
    expect(fm).toEqual({
      title: 'Carpet cleaning',
      category: 'services',
      tags: ['home', 'cleaning'],
      aliases: ['rug cleaning', 'covoare', 'curățare covoare', 'химчистка ковров'],
      updated: '2026-11-21',
      reviewed: true,
      expiresWhen: null,
      expired: null,
    });
  });

  it('parses YAML block lists', () => {
    const note = parseNote('---\ntitle: T\naliases:\n  - one\n  - "two, three"\n---\n');
    expect(readFrontmatter(note, { title: '', category: '' }).aliases).toEqual(['one', 'two, three']);
  });

  it('parses entries with ids, tags and types', () => {
    const entries = listEntries(parseNote(SAMPLE));
    expect(entries.map(e => [e.key, e.date, e.type])).toEqual([
      ['k3f9', '2026-11-21', 'contact'],
      ['p2a1', '2026-11-21', 'price'],
      ['v8c4', '2026-11-28', 'verdict'],
    ]);
    expect(entries[1]!.tags).toEqual(['cheap']);
    expect(entries[1]!.text).toBe('450 MDL for 3 rugs #cheap');
  });

  it('keeps description text out of entries and returns it as body text', () => {
    expect(bodyText(parseNote(SAMPLE))).toBe('Short description of the vendor search.\n<!-- a comment -->');
  });

  it('gives id-less hand-written lines stable distinct keys', () => {
    const note = parseNote('- 2026-01-01 [fact] same\n- 2026-01-01 [fact] same\n');
    const [a, b] = listEntries(note);
    expect(a!.id).toBeNull();
    expect(a!.key).not.toBe(b!.key);
    expect(listEntries(parseNote('- 2026-01-01 [fact] same\n- 2026-01-01 [fact] same\n')).map(e => e.key)).toEqual([
      a!.key,
      b!.key,
    ]);
  });

  it('appends one entry line and changes nothing else', () => {
    const note = parseNote(SAMPLE);
    const id = appendEntry(note, { date: '2026-12-01', type: 'fact', text: 'Opens at 9\nsharp' });
    const out = serializeNote(note);
    expect(out).toBe(`${SAMPLE}- 2026-12-01 [fact] Opens at 9 sharp ^${id}\n`);
    expect(id).toMatch(/^[a-z0-9]{4}$/);
  });

  it('edits and removes a single entry by id', () => {
    const note = parseNote(SAMPLE);
    expect(replaceEntry(note, 'p2a1', { text: '500 MDL for 3 rugs' })).toBe(true);
    expect(removeEntry(note, 'k3f9')).toBe(true);
    expect(removeEntry(note, 'nope')).toBe(false);
    const out = serializeNote(note);
    expect(out).toContain('- 2026-11-21 [price] 500 MDL for 3 rugs ^p2a1');
    expect(out).not.toContain('k3f9');
    expect(out).toContain('custom_key: keep me');
    expect(out).toContain('<!-- a comment -->');
  });

  it('assigns an id when editing an id-less line', () => {
    const note = parseNote('- 2026-01-01 [fact] old\n');
    const [e] = listEntries(note);
    replaceEntry(note, e!.key, { text: 'new' });
    expect(serializeNote(note)).toMatch(/^- 2026-01-01 \[fact\] new \^[a-z0-9]{4}\n$/);
  });

  it('updates frontmatter keys in place, preserving unknown keys', () => {
    const note = parseNote(SAMPLE);
    setFrontmatterKey(note, 'updated', '2027-01-01');
    setFrontmatterList(note, 'aliases', ['a', 'b, c']);
    const out = serializeNote(note);
    expect(out).toContain('updated: 2027-01-01\n');
    expect(out).toContain('aliases: [a, "b, c"]\n');
    expect(out).toContain('custom_key: keep me');
    expect(out.split('\n').filter(l => l.startsWith('aliases:'))).toHaveLength(1);
  });

  it('generates ids that avoid collisions', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 200; i++) taken.add(newEntryId(taken));
    expect(taken.size).toBe(200);
  });

  it('treats a note as reviewed unless the frontmatter says `reviewed: false`', () => {
    const reviewedOf = (line: string) =>
      readFrontmatter(parseNote(['---', 'title: T', ...(line ? [line] : []), '---', ''].join('\n')), {
        title: 'x',
        category: 'y',
      }).reviewed;
    expect(reviewedOf('')).toBe(true);
    expect(reviewedOf('reviewed: true')).toBe(true);
    expect(reviewedOf('reviewed: yes')).toBe(true);
    expect(reviewedOf('reviewed: false')).toBe(false);
    expect(readFrontmatter(parseNote(SAMPLE), { title: 'x', category: 'y' }).reviewed).toBe(true);
  });

  it('createNoteText writes `reviewed: false` after `updated` only when asked', () => {
    const base = { title: 'Engine oil', category: 'car', tags: [], aliases: [], updated: '2026-11-21' };
    const unreviewed = createNoteText({ ...base, reviewed: false });
    expect(unreviewed).toContain('updated: 2026-11-21\nreviewed: false\n---');
    expect(readFrontmatter(parseNote(unreviewed), { title: 'x', category: 'y' }).reviewed).toBe(false);
    expect(createNoteText(base)).not.toContain('reviewed');
    expect(createNoteText({ ...base, reviewed: true })).not.toContain('reviewed');
  });

  it('edits the right one of two identical id-less lines', () => {
    const note = parseNote('- 2026-01-01 [fact] same\n- 2026-01-01 [fact] same\n');
    const [, second] = listEntries(note);
    expect(second!.index).toBe(1);
    expect(replaceEntry(note, second!.key, { text: 'changed' })).toBe(true);
    expect(serializeNote(note)).toMatch(/^- 2026-01-01 \[fact\] same\n- 2026-01-01 \[fact\] changed \^[a-z0-9]{4}\n$/);

    const other = parseNote('- 2026-01-01 [fact] same\n- 2026-01-01 [fact] same\nend\n');
    expect(removeEntry(other, listEntries(other)[1]!.key)).toBe(true);
    expect(serializeNote(other)).toBe('- 2026-01-01 [fact] same\nend\n');
  });

  it('round-trips quotes, backslashes and commas in frontmatter values', () => {
    const tricky = ['Restaurant "La Placinte"', 'C:\\path\\x', 'a, b', "it's", '[x]'];
    const note = parseNote(
      createNoteText({ title: tricky[0]!, category: 'food', tags: tricky, aliases: tricky, updated: '2026-01-01' }),
    );
    const fm = readFrontmatter(note, { title: 'x', category: 'y' });
    expect(fm.title).toBe(tricky[0]);
    expect(fm.tags).toEqual(tricky);
    expect(fm.aliases).toEqual(tricky);

    setFrontmatterList(note, 'aliases', fm.aliases);
    expect(readFrontmatter(parseNote(serializeNote(note)), { title: 'x', category: 'y' }).aliases).toEqual(tricky);
  });

  it("reads hand-written YAML single-quoted values ('' is a quote)", () => {
    const note = parseNote("---\ntitle: 'Bob''s shop'\naliases: ['it''s', \"x\"]\n---\n");
    const fm = readFrontmatter(note, { title: 'x', category: 'y' });
    expect(fm.title).toBe("Bob's shop");
    expect(fm.aliases).toEqual(["it's", 'x']);
  });

  it('never writes a raw newline into the frontmatter', () => {
    const text = createNoteText({
      title: 'Acme\n---',
      category: 'misc',
      tags: ['a\nb'],
      aliases: [],
      updated: '2026-01-01',
      reviewed: false,
    });
    const fm = readFrontmatter(parseNote(text), { title: 'x', category: 'y' });
    expect(fm).toMatchObject({ title: 'Acme\n---', tags: ['a\nb'], reviewed: false, updated: '2026-01-01' });
    expect(oneLine('  Acme\n---\t x ')).toBe('Acme --- x');
  });

  it('appends and re-parses a general `note` entry', () => {
    const note = parseNote(SAMPLE);
    const id = appendEntry(note, { date: '2026-11-22', type: 'note', text: 'Idea for the bee game' });
    const entry = listEntries(parseNote(serializeNote(note))).find(e => e.id === id);
    expect(entry).toMatchObject({ type: 'note', text: 'Idea for the bee game', date: '2026-11-22' });
  });

  it('does not treat a line with an impossible calendar date as an entry', () => {
    const note = parseNote('---\ntitle: X\n---\n- 2026-02-30 [fact] nope\n- 2026-02-28 [fact] ok\n');
    expect(listEntries(note).map(e => e.date)).toEqual(['2026-02-28']);
  });

  it('parses basedOn, expires and expired fields off the end of an entry line and round-trips them', () => {
    const line =
      '- 2026-11-20 [price] NUC8 for 3,000 MDL #nuc [basedOn:: ab12, cd34] [expires:: Alex buys a mini PC] ' +
      '[expired:: 2026-11-28 bought a NUC] ^ef56';
    const text = `---\ntitle: X\nexpires: voucher used or after 2026-12-31\nexpired: 2026-11-28 sold\n---\n${line}\n`;
    const note = parseNote(text);
    expect(serializeNote(note)).toBe(text);
    expect(listEntries(note)[0]).toMatchObject({
      text: 'NUC8 for 3,000 MDL #nuc',
      tags: ['nuc'],
      id: 'ef56',
      basedOn: ['ab12', 'cd34'],
      expiresWhen: 'Alex buys a mini PC',
      expired: { date: '2026-11-28', reason: 'bought a NUC' },
    });
    expect(readFrontmatter(note, { title: 'x', category: 'y' })).toMatchObject({
      expiresWhen: 'voucher used or after 2026-12-31',
      expired: { date: '2026-11-28', reason: 'sold' },
    });
  });

  it('writes the fields back in a fixed order and keeps them through an edit', () => {
    const note = parseNote('');
    const id = appendEntry(note, {
      date: '2026-11-20',
      type: 'fact',
      text: 'Offer',
      basedOn: ['ab12'],
      expiresWhen: 'offer [ends] after 2026-12-01',
    });
    expect(note.body.at(-1)!.raw).toBe(
      `- 2026-11-20 [fact] Offer [basedOn:: ab12] [expires:: offer (ends) after 2026-12-01] ^${id}`,
    );
    replaceEntry(note, id, { text: 'Offer, 10% off', expired: { date: '2026-12-02', reason: 'ended' } });
    expect(listEntries(note)[0]).toMatchObject({
      text: 'Offer, 10% off',
      basedOn: ['ab12'],
      expiresWhen: 'offer (ends) after 2026-12-01',
      expired: { date: '2026-12-02', reason: 'ended' },
    });
    replaceEntry(note, id, { expiresWhen: null });
    expect(listEntries(note)[0]!.expiresWhen).toBeNull();
  });

  it('keeps a given id unless the note already uses it', () => {
    const note = parseNote('- 2026-01-01 [fact] a ^ab12\n');
    expect(appendEntry(note, { date: '2026-01-02', type: 'fact', text: 'b', id: 'cd34' })).toBe('cd34');
    const renamed = appendEntry(note, { date: '2026-01-03', type: 'fact', text: 'c', id: 'ab12' }, ['zz99']);
    expect(renamed).not.toBe('ab12');
    expect(listEntries(note).map(e => e.id)).toEqual(['ab12', 'cd34', renamed]);
  });
});

const WITH_REFERENCE = `---
title: Vacation
category: work
---

> [!reference] Leave rules
> Leave pay = average daily pay of the last 6 months.
>
> - Ask before booking over a public holiday.

- 2026-07-01 [fact] Took 5 days (Jul 1-5) ^ab12
`;

describe('reference block', () => {
  it('round-trips a note that has one, byte for byte', () => {
    expect(serializeNote(parseNote(WITH_REFERENCE))).toBe(WITH_REFERENCE);
    expect(serializeNote(parseNote(WITH_REFERENCE.replace(/\n/g, '\r\n')))).toBe(WITH_REFERENCE.replace(/\n/g, '\r\n'));
  });

  it('reads the callout text, keeps it out of bodyText and never treats its lines as entries', () => {
    const note = parseNote(WITH_REFERENCE + '> [!reference]\n> - 2026-01-01 [fact] not an entry ^zz99\n');
    expect(readReference(note)).toBe(
      'Leave rules\nLeave pay = average daily pay of the last 6 months.\n\n- Ask before booking over a public holiday.' +
        '\n\n- 2026-01-01 [fact] not an entry ^zz99',
    );
    expect(bodyText(note)).toBe('');
    expect(listEntries(note).map(e => e.id)).toEqual(['ab12']);
    expect(readReference(parseNote(SAMPLE))).toBeNull();
    // Other blockquotes and callouts stay ordinary, indexed free text.
    expect(bodyText(parseNote('> [!note] plain quote\n> more\n'))).toBe('> [!note] plain quote\n> more');
  });

  it('adds a block above the body, replaces it in place and clears it without leaving a gap', () => {
    const note = parseNote(SAMPLE);
    setReference(note, '\nRule one\n\nRule two  \n');
    const added = serializeNote(note);
    expect(added).toContain('custom_key: keep me\n---\n> [!reference]\n> Rule one\n>\n> Rule two\n\nShort description');
    expect(readReference(note)).toBe('Rule one\n\nRule two');
    expect(listEntries(note).map(e => e.id)).toEqual(['k3f9', 'p2a1', 'v8c4']);

    setReference(note, 'Only rule');
    expect(serializeNote(note)).toContain('---\n> [!reference]\n> Only rule\n\nShort description');
    setReference(note, null);
    expect(serializeNote(note)).toBe(SAMPLE);
  });

  it('collapses several blocks into one and treats blank text as clearing', () => {
    const note = parseNote(WITH_REFERENCE + '\n> [!reference]\n> second\n');
    setReference(note, 'merged');
    expect(serializeNote(note).match(/\[!reference\]/g)).toHaveLength(1);
    setReference(note, '  \n ');
    expect(readReference(note)).toBeNull();
  });

  it('writes a blank line between the block and the first entry of a new note', () => {
    const note = parseNote(
      createNoteText({ title: 'V', category: 'work', tags: [], aliases: [], updated: '2026-12-01' }),
    );
    setReference(note, 'Rules');
    appendEntry(note, { date: '2026-12-01', type: 'fact', text: 'First', id: 'ab12' });
    expect(serializeNote(note)).toMatch(/---\n> \[!reference\]\n> Rules\n\n- 2026-12-01 \[fact\] First \^ab12\n$/);
  });

  it('counts a note with only a reference block as not empty', () => {
    const note = parseNote(WITH_REFERENCE);
    removeEntry(note, 'ab12');
    expect(isEmptyNote(note)).toBe(false);
    setReference(note, null);
    expect(isEmptyNote(note)).toBe(true);
  });
});

describe('undo clause', () => {
  it('appends a one-line Undo: clause and detects it', () => {
    expect(withUndo('Moved restic to 03:00', '  scripts/x.sh\n revert ')).toBe(
      'Moved restic to 03:00 Undo: scripts/x.sh revert',
    );
    expect(withUndo('Plain text', undefined)).toBe('Plain text');
    expect(withUndo('Plain text', '   ')).toBe('Plain text');
    expect(hasUndo('did X. undo: Y')).toBe(true);
    expect(hasUndo('redo: Y')).toBe(false);
    expect(hasUndo('no rollback here')).toBe(false);
  });
});
