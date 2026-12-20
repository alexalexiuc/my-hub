import { randomInt } from 'node:crypto';
import { isIsoDateStr } from '@my-hub/shared/utils';

/** Entry kinds the MCP tools accept. Hand-edited files may use others; the parser keeps them as-is. */
export const ENTRY_TYPES = [
  'note',
  'idea',
  'fact',
  'verdict',
  'contact',
  'price',
  'how-to',
  'change',
  'decision',
  'gotcha',
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];
/** The type the tools use when none fits better. */
export const DEFAULT_ENTRY_TYPE: EntryType = 'note';
/** The category that holds system memory (servers, setups: changes, decisions, gotchas), apart from personal notes. */
export const SYSTEM_CATEGORY = 'system';

/** Marks the rollback part of an entry's text. A `change` entry must contain it. */
const UNDO_RE = /\bundo:/i;

/** Whether the entry text already carries an `Undo:` clause. */
export function hasUndo(text: string): boolean {
  return UNDO_RE.test(text);
}

/** Appends `Undo: <undo>` to an entry text (both collapsed to one line); returns the text as-is without `undo`. */
export function withUndo(text: string, undo: string | undefined): string {
  const how = undo === undefined ? '' : oneLine(undo);
  return how ? `${oneLine(text)} Undo: ${how}` : text;
}

const ENTRY_RE = /^- (\d{4}-\d{2}-\d{2}) \[([^\]\s]+)\] (.*?)(?: \^([a-z0-9]{2,16}))?\s*$/;
const TAG_RE = /(?:^|\s)#([\p{L}\p{N}_-]+)/gu;
const KEY_LINE_RE = /^([A-Za-z_][\w-]*):(?:\s*(.*))?$/;
/** A trailing Dataview-style inline field of an entry line: ` [basedOn:: …]`, ` [expires:: …]`, ` [expired:: …]`. */
const FIELD_RE = /\s*\[(basedOn|expires|expired):: ([^\]]*)\]$/;
const EXPIRED_RE = /^(\d{4}-\d{2}-\d{2})(?:\s+(.*))?$/;

/** One `- YYYY-MM-DD [type] text #tags ^id` line. `raw` is the exact original line. */
export interface EntryLine {
  kind: 'entry';
  raw: string;
  date: string;
  type: string;
  /** Text without the trailing `^id` (tags stay inside the text). */
  text: string;
  tags: string[];
  /** The `^id`, or null for hand-written lines that have none yet. */
  id: string | null;
  /** `[basedOn:: a, b]`: ids of the entries this one was derived from. */
  basedOn: string[];
  /** `[expires:: …]`: free-text condition that makes the entry obsolete. */
  expiresWhen: string | null;
  /** `[expired:: YYYY-MM-DD reason]`: set once the entry was archived. */
  expired: Expired | null;
}

/** When and why an entry or note was archived. */
export interface Expired {
  date: string;
  reason: string;
}

/** Any other body line (description, blank line, comment, a malformed bullet...). Preserved verbatim. */
export interface TextLine {
  kind: 'text';
  raw: string;
}

export type BodyLine = EntryLine | TextLine;

export interface Frontmatter {
  title: string;
  category: string;
  tags: string[];
  aliases: string[];
  updated: string | null;
  /** False only when the file says `reviewed: false` (a note created by `remember` that no review pass has seen). */
  reviewed: boolean;
  /** `expires:` — condition that makes the whole note obsolete. */
  expiresWhen: string | null;
  /** `expired: YYYY-MM-DD reason` — the whole note is archived. */
  expired: Expired | null;
}

/**
 * A parsed note that keeps every original line, so `serializeNote(parseNote(x)) === x` byte for byte
 * and edits only touch the lines they change (unknown frontmatter keys, comments and spacing survive).
 */
export interface ParsedNote {
  /** Raw frontmatter lines between (not including) the `---` fences; empty when the file has none. */
  frontmatterLines: string[];
  hasFrontmatter: boolean;
  body: BodyLine[];
  /** True when the original text ended with a newline. */
  trailingNewline: boolean;
  /** Original line terminator, kept so CRLF files stay CRLF. */
  eol: '\n' | '\r\n';
}

/** A derived key for an entry: its `^id`, or a stable content hash key for lines that have none. */
export interface KeyedEntry extends EntryLine {
  key: string;
  /** Position of the line in `ParsedNote.body`, so identical lines can be told apart. */
  index: number;
}

/** Splits an inline `[a, "b, c", 'd']` list. Quoted items keep their escapes until `unquote` decodes them. */
function splitList(value: string): string[] {
  const inner = value.trim().replace(/^\[/, '').replace(/\]$/, '');
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    cur += ch;
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) cur += inner[++i];
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ',') {
      out.push(unquote(cur.slice(0, -1)));
      cur = '';
    }
  }
  out.push(unquote(cur));
  return out.filter(Boolean);
}

/**
 * Decodes a scalar written by `quoteIfNeeded` (JSON-style `"..."`) or by hand (YAML `'...'` with `''` for a
 * quote). Unquoted values are only trimmed.
 */
function unquote(value: string): string {
  const v = value.trim();
  if (v.length < 2 || v.at(-1) !== v[0]) return v;
  if (v[0] === '"') {
    try {
      return String(JSON.parse(v));
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v[0] === "'") return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/** Quotes a frontmatter scalar when YAML would misread it. Control characters are escaped, never written raw. */
function quoteIfNeeded(value: string): string {
  return /[,\]\[:#"'\\\u0000-\u001f]/.test(value) || value !== value.trim() ? JSON.stringify(value) : value;
}

/**
 * Collapses whitespace runs (newlines included) to one space and trims. Titles, aliases and tags go through it
 * before they are written, so a value can never span lines and break the frontmatter.
 */
export function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Splits a markdown file into frontmatter lines and body lines, classifying entry lines. */
export function parseNote(source: string): ParsedNote {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const trailingNewline = source.endsWith('\n');
  const lines = source.split(/\r?\n/);
  if (trailingNewline) lines.pop();

  let frontmatterLines: string[] = [];
  let hasFrontmatter = false;
  let start = 0;
  if (lines[0] === '---') {
    const close = lines.indexOf('---', 1);
    if (close > 0) {
      hasFrontmatter = true;
      frontmatterLines = lines.slice(1, close);
      start = close + 1;
    }
  }
  const body = lines.slice(start).map(parseBodyLine);
  return { frontmatterLines, hasFrontmatter, body, trailingNewline, eol };
}

function parseBodyLine(raw: string): BodyLine {
  const m = ENTRY_RE.exec(raw);
  // A calendar-invalid date (2026-02-30) is not an entry: it stays free text and can never reach the date column.
  if (!m || !isIsoDateStr(m[1]!)) return { kind: 'text', raw };
  const [, date, type, , id] = m;
  let text = m[3] ?? '';
  let basedOn: string[] = [];
  let expiresWhen: string | null = null;
  let expired: Expired | null = null;
  for (let f = FIELD_RE.exec(text); f; f = FIELD_RE.exec(text)) {
    const value = f[2]!.trim();
    if (f[1] === 'basedOn') basedOn = value.split(/[\s,]+/).filter(Boolean);
    else if (f[1] === 'expires') expiresWhen = value || null;
    else expired = parseExpired(value);
    text = text.slice(0, f.index);
  }
  const tags = [...text.matchAll(TAG_RE)].map(t => t[1]!.toLowerCase());
  return { kind: 'entry', raw, date: date!, type: type!, text, tags, id: id ?? null, basedOn, expiresWhen, expired };
}

/** Parses `YYYY-MM-DD reason` (the stored form of an expiry). Null when it does not start with a date. */
function parseExpired(value: string): Expired | null {
  const m = EXPIRED_RE.exec(value.trim());
  return m && isIsoDateStr(m[1]!) ? { date: m[1]!, reason: (m[2] ?? '').trim() } : null;
}

/** One-line text that is safe inside a `[field:: …]` (brackets become parentheses). */
export function fieldValue(value: string): string {
  return oneLine(value).replace(/\[/g, '(').replace(/\]/g, ')');
}

/** Joins the parsed lines back into file text. Unedited notes round-trip exactly. */
export function serializeNote(note: ParsedNote): string {
  const out: string[] = [];
  if (note.hasFrontmatter) out.push('---', ...note.frontmatterLines, '---');
  for (const line of note.body) out.push(line.raw);
  return out.join(note.eol) + (note.trailingNewline || out.length === 0 ? note.eol : '');
}

/** Reads the known frontmatter keys. Missing keys fall back to the given defaults. */
export function readFrontmatter(note: ParsedNote, fallback: { title: string; category: string }): Frontmatter {
  const data = new Map<string, string>();
  const lines = note.frontmatterLines;
  for (let i = 0; i < lines.length; i++) {
    const m = KEY_LINE_RE.exec(lines[i]!);
    if (!m) continue;
    let value = (m[2] ?? '').trim();
    if (value === '') {
      // YAML block list: following "- item" lines.
      const items: string[] = [];
      while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1]!)) {
        items.push(unquote(lines[++i]!.replace(/^\s+-\s+/, '')));
      }
      if (items.length) value = `[${items.map(quoteIfNeeded).join(', ')}]`;
    }
    data.set(m[1]!, value);
  }
  const list = (key: string) => (data.has(key) ? splitList(data.get(key)!) : []);
  return {
    title: unquote(data.get('title') ?? '') || fallback.title,
    category: unquote(data.get('category') ?? '') || fallback.category,
    tags: list('tags'),
    aliases: list('aliases'),
    updated: unquote(data.get('updated') ?? '') || null,
    reviewed: unquote(data.get('reviewed') ?? '') !== 'false',
    expiresWhen: unquote(data.get('expires') ?? '') || null,
    expired: parseExpired(unquote(data.get('expired') ?? '')),
  };
}

/** Sets one top-level frontmatter key, replacing the existing line (and its block list) or inserting it. */
export function setFrontmatterKey(note: ParsedNote, key: string, value: string): void {
  const lines = note.frontmatterLines;
  const idx = lines.findIndex(l => KEY_LINE_RE.exec(l)?.[1] === key);
  const next = `${key}: ${value}`;
  if (idx === -1) {
    lines.push(next);
  } else {
    let end = idx + 1;
    while (end < lines.length && /^\s+-\s+/.test(lines[end]!)) end++;
    lines.splice(idx, end - idx, next);
  }
  note.hasFrontmatter = true;
}

/** Removes one top-level frontmatter key (and its block list). No-op when absent. */
export function removeFrontmatterKey(note: ParsedNote, key: string): void {
  const lines = note.frontmatterLines;
  const idx = lines.findIndex(l => KEY_LINE_RE.exec(l)?.[1] === key);
  if (idx === -1) return;
  let end = idx + 1;
  while (end < lines.length && /^\s+-\s+/.test(lines[end]!)) end++;
  lines.splice(idx, end - idx);
}

/** Sets (or, with null, removes) a scalar frontmatter key, quoting the value when YAML needs it. */
export function setFrontmatterScalar(note: ParsedNote, key: string, value: string | null): void {
  if (value === null) removeFrontmatterKey(note, key);
  else setFrontmatterKey(note, key, quoteIfNeeded(oneLine(value)));
}

/** The stored form of an expiry: `YYYY-MM-DD reason`. */
export function formatExpired(expired: Expired): string {
  return `${expired.date}${expired.reason ? ` ${fieldValue(expired.reason)}` : ''}`;
}

/** Writes a list-valued frontmatter key in inline form (`[a, b]`). */
export function setFrontmatterList(note: ParsedNote, key: string, items: string[]): void {
  setFrontmatterKey(note, key, `[${items.map(quoteIfNeeded).join(', ')}]`);
}

/** Entries of a note, each with a stable key (`^id`, or `h<hash>[-n]` for lines that have no id). */
export function listEntries(note: ParsedNote): KeyedEntry[] {
  const seen = new Map<string, number>();
  const out: KeyedEntry[] = [];
  note.body.forEach((line, index) => {
    if (line.kind !== 'entry') return;
    let key = line.id ?? `h${shortHash(line.raw)}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    if (n > 0) key = `${key}-${n}`;
    out.push({ ...line, key, index });
  });
  return out;
}

/** First line of a reference block: an Obsidian callout `> [!reference]`, optionally folded (`+`/`-`) and titled. */
const REFERENCE_START_RE = /^>\s*\[!reference\][+-]?\s*(.*)$/i;

/** `[start, end)` body index ranges of every `> [!reference]` callout (marker line plus its following `>` lines). */
export function referenceRanges(note: ParsedNote): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < note.body.length; i++) {
    if (note.body[i]!.kind !== 'text' || !REFERENCE_START_RE.test(note.body[i]!.raw)) continue;
    let end = i + 1;
    while (end < note.body.length && note.body[end]!.kind === 'text' && note.body[end]!.raw.startsWith('>')) end++;
    out.push([i, end]);
    i = end - 1;
  }
  return out;
}

/** Body indexes that belong to a reference block. */
function referenceIndexes(note: ParsedNote): Set<number> {
  const set = new Set<number>();
  for (const [start, end] of referenceRanges(note)) for (let i = start; i < end; i++) set.add(i);
  return set;
}

/**
 * The note's reference block: text (rules, instructions, templates, background...) kept in the file and shown by
 * `notes_read` but never indexed. The callout's `> ` prefixes are stripped; a title after the marker becomes the
 * first line; several blocks are joined with a blank line. Null when the note has none (or only empty ones).
 */
export function readReference(note: ParsedNote): string | null {
  const blocks = referenceRanges(note).map(([start, end]) => {
    const title = REFERENCE_START_RE.exec(note.body[start]!.raw)![1]!.trim();
    const lines = note.body.slice(start + 1, end).map(l => l.raw.replace(/^> ?/, '').trimEnd());
    return trimBlankLines([...(title ? [title] : []), ...lines]).join('\n');
  });
  const text = blocks.filter(Boolean).join('\n\n');
  return text || null;
}

function trimBlankLines(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && lines[a]!.trim() === '') a++;
  while (b > a && lines[b - 1]!.trim() === '') b--;
  return lines.slice(a, b);
}

/**
 * Sets, replaces or (with null / blank text) removes the reference block. Only the block's own lines change: it
 * is written where the first existing block was, else above the rest of the body, with a blank line after it.
 * Every other block is removed, so a note has at most one afterwards.
 */
export function setReference(note: ParsedNote, text: string | null): void {
  const ranges = referenceRanges(note);
  let at = ranges[0]?.[0] ?? note.body.findIndex(l => l.raw.trim() !== '');
  if (at === -1) at = note.body.length;
  for (const [start, end] of [...ranges].reverse()) note.body.splice(start, end - start);

  const lines = trimBlankLines((text ?? '').split(/\r?\n/).map(l => l.trimEnd()));
  if (lines.length === 0) {
    // Drop the blank line that separated the removed block, so clearing leaves no double gap.
    const prevBlank = at === 0 || note.body[at - 1]!.raw.trim() === '';
    if (ranges.length && at < note.body.length && note.body[at]!.raw.trim() === '' && prevBlank)
      note.body.splice(at, 1);
    return;
  }
  const block: TextLine[] = ['> [!reference]', ...lines.map(l => (l ? `> ${l}` : '>'))].map(raw => ({
    kind: 'text',
    raw,
  }));
  if (at < note.body.length && note.body[at]!.raw.trim() !== '') block.push({ kind: 'text', raw: '' });
  note.body.splice(at, 0, ...block);
  if (at + block.length >= note.body.length) note.trailingNewline = true;
}

/** True when the note has neither entries, free text nor a reference block: nothing left worth keeping. */
export function isEmptyNote(note: ParsedNote): boolean {
  return listEntries(note).length === 0 && bodyText(note) === '' && readReference(note) === null;
}

/**
 * The free text between frontmatter and entries (description, headings). Entries and the reference block are
 * excluded: this is what gets indexed.
 */
export function bodyText(note: ParsedNote): string {
  const reference = referenceIndexes(note);
  return note.body
    .filter((l, i): l is TextLine => l.kind === 'text' && !reference.has(i))
    .map(l => l.raw.trim())
    .filter(Boolean)
    .join('\n');
}

/** The optional parts of an entry line besides its text. */
export interface EntryFields {
  basedOn?: string[];
  expiresWhen?: string | null;
  expired?: Expired | null;
}

/** Formats an entry line: `- date [type] text [basedOn:: …] [expires:: …] [expired:: …] ^id`. */
function formatEntryLine(entry: { date: string; type: string; text: string; id: string } & EntryFields): string {
  const parts = [`- ${entry.date} [${entry.type}] ${entry.text.replace(/\s*\n\s*/g, ' ').trim()}`];
  const basedOn = (entry.basedOn ?? []).map(id => id.replace(/[^a-z0-9]/gi, '').toLowerCase()).filter(Boolean);
  if (basedOn.length) parts.push(`[basedOn:: ${[...new Set(basedOn)].join(', ')}]`);
  const expires = entry.expiresWhen ? fieldValue(entry.expiresWhen) : '';
  if (expires) parts.push(`[expires:: ${expires}]`);
  if (entry.expired) parts.push(`[expired:: ${formatExpired(entry.expired)}]`);
  return `${parts.join(' ')} ^${entry.id}`;
}

/** Random short id (4 lowercase alphanumerics) not present in `taken`, Obsidian block-reference style. */
export function newEntryId(taken: Iterable<string>): string {
  const used = new Set(taken);
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let len = 4; ; len++) {
    for (let attempt = 0; attempt < 50; attempt++) {
      let id = '';
      for (let i = 0; i < len; i++) id += alphabet[randomInt(alphabet.length)];
      if (!used.has(id)) return id;
    }
  }
}

/**
 * Appends an entry line after the last entry (or at the end of the body). Returns the line's id: `entry.id` when
 * given and not already used in this note, else a new one that also avoids `alsoAvoid` (ids used elsewhere).
 */
export function appendEntry(
  note: ParsedNote,
  entry: { date: string; type: string; text: string; id?: string | null } & EntryFields,
  alsoAvoid: Iterable<string> = [],
): string {
  const inNote = new Set(listEntries(note).map(e => e.id ?? e.key));
  const id = entry.id && !inNote.has(entry.id) ? entry.id : newEntryId([...inNote, ...alsoAvoid]);
  const raw = formatEntryLine({ ...entry, id });
  const parsed = parseBodyLine(raw);
  // Drop trailing blank lines so entries stay contiguous, then append.
  while (note.body.length && note.body.at(-1)!.kind === 'text' && note.body.at(-1)!.raw.trim() === '') note.body.pop();
  // Keep a blank line after a reference callout, or Markdown would read the entry as part of the quote.
  if (note.body.at(-1)?.raw.startsWith('>')) note.body.push({ kind: 'text', raw: '' });
  note.body.push(parsed);
  note.trailingNewline = true;
  return id;
}

/** Replaces one entry line (matched by key). Fields left undefined keep their value. Returns false when not found. */
export function replaceEntry(
  note: ParsedNote,
  key: string,
  patch: { text?: string; type?: string } & EntryFields,
): boolean {
  const entries = listEntries(note);
  const target = entries.find(e => e.key === key);
  if (!target) return false;
  const id = target.id ?? newEntryId(entries.map(e => e.id ?? e.key));
  note.body[target.index] = parseBodyLine(
    formatEntryLine({
      date: target.date,
      type: patch.type ?? target.type,
      text: patch.text ?? target.text,
      basedOn: patch.basedOn ?? target.basedOn,
      expiresWhen: patch.expiresWhen === undefined ? target.expiresWhen : patch.expiresWhen,
      expired: patch.expired === undefined ? target.expired : patch.expired,
      id,
    }),
  );
  return true;
}

/** Removes one entry line (matched by key). Returns false when not found. */
export function removeEntry(note: ParsedNote, key: string): boolean {
  const target = listEntries(note).find(e => e.key === key);
  if (!target) return false;
  note.body.splice(target.index, 1);
  return true;
}

/** Builds a brand-new note file. */
export function createNoteText(meta: {
  title: string;
  category: string;
  tags: string[];
  aliases: string[];
  updated: string;
  /** Pass false to mark the note as awaiting a duplicate review. */
  reviewed?: boolean;
  expiresWhen?: string | null;
}): string {
  const lines = [
    '---',
    `title: ${quoteIfNeeded(meta.title)}`,
    `category: ${meta.category}`,
    `tags: [${meta.tags.map(quoteIfNeeded).join(', ')}]`,
    `aliases: [${meta.aliases.map(quoteIfNeeded).join(', ')}]`,
    `updated: ${meta.updated}`,
    ...(meta.reviewed === false ? ['reviewed: false'] : []),
    ...(meta.expiresWhen ? [`expires: ${quoteIfNeeded(oneLine(meta.expiresWhen))}`] : []),
    '---',
    '',
  ];
  return lines.join('\n');
}

function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
