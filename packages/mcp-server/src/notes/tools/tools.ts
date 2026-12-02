import { McpServer } from '@modelcontextprotocol/server';
import { defineTool, registerTools } from '../../shared/toolsUtils';
import {
  AddAliasSchema,
  addAliasTool,
  CheckExpirySchema,
  checkExpiryTool,
  ExpireSchema,
  expireTool,
  MoveNoteSchema,
  moveNoteTool,
  RemoveAliasSchema,
  removeAliasTool,
  RemoveTagSchema,
  removeTagTool,
  SetExpirySchema,
  setExpiryTool,
  BrowseNotesSchema,
  browseNotesTool,
  DeleteEntrySchema,
  deleteEntryTool,
  EditEntrySchema,
  editEntryTool,
  MarkReviewedSchema,
  markReviewedTool,
  MergeNotesSchema,
  mergeNotesTool,
  ReadNoteSchema,
  readNoteTool,
  RecentSchema,
  recentNotesTool,
  RememberSchema,
  rememberTool,
  ReviewDuplicatesSchema,
  reviewDuplicatesTool,
  SearchNotesSchema,
  searchNotesTool,
  SetReferenceSchema,
  setReferenceTool,
} from './notes';

const SCOPE =
  "The user's personal notebook: anything they want written down and found again later, such as practical " +
  'facts, vendors and verdicts, prices, how-tos, part sizes, ideas and short notes on any topic. Notes are written in ' +
  'English (titles, entries, aliases, tags), even when the user writes in another language; keep proper names, ' +
  'codes and shop names as they are.';

/** Shared by the tools that write: how a correction propagates to the entries that state or depend on it. */
const CORRECTIONS =
  'CORRECTIONS: when the user corrects something, or it becomes clear an earlier statement or assumption (the ' +
  "user's or your own) was wrong, in the same turn notes_search for entries that state it or were built on it and " +
  'fix them with notes_edit_entry (or remove them with notes_delete_entry). Act when the correction is clear; ask ' +
  'in one short line when unsure. A correction replaces the wrong entry: edit it, never append a contradicting ' +
  'entry next to it. Say in one line what was fixed or removed. Results list `affectedEntries` (entries whose ' +
  '`basedOn` points at the changed one): review and fix those too.';

/** Shared by the tools that save or browse: temporary info gets a condition, events trigger a check. */
const EXPIRY =
  'EXPIRY: when saving temporary info (candidates, listings, vouchers, offers, plans), set `expiresWhen` (entry) ' +
  'or `noteExpiresWhen` (whole note): a plain-language condition for when it stops applying ("Alex buys a mini ' +
  'PC", "voucher used or after 2026-12-31"). The server never decides a condition is met; you do. Whenever a ' +
  "note or entry you get back carries `expiresWhen`, judge it against the conversation and today's date. When " +
  'the user mentions an event that may resolve something ("I bought the NUC", "sold the RAV4"), call ' +
  'notes_check_expiry. If a condition looks met, say so in one line and notes_expire it only after the user ' +
  'confirms.';

const notesTools = [
  defineTool({
    name: 'notes_search',
    description:
      `${SCOPE} Search it before answering recall questions ("what was…", "did I note…", "what did I write ` +
      'about…", "which X did I use…", "how much did it cost"); never say you don\'t know before searching. ' +
      'Pass 2-4 query variants of the same question: English synonyms and broader or narrower terms, no translations. Typos and vague ' +
      'wording are fine. Returns the best notes (path, title, category, score) each with its best matching entry lines ' +
      '(id, date, type, text) - usually enough to answer without notes_read. `matchedBy` shows which search ' +
      'legs hit; a hit matched only by "vec"/"namesVec" with a low score may be unrelated, so say when nothing ' +
      'convincing was found instead of guessing. `timings` is server-side latency. For one specific fact only; for ' +
      '"what is on my list / what do I have about X" use notes_browse, then notes_read. Expired (archived) notes ' +
      'and entries are hidden unless `includeExpired`; entries show their `expiresWhen` condition and `basedOn` ' +
      'ids when set. A hit with `hasReference: true` belongs to a note that also has a reference block, text search ' +
      'never sees (rules, instructions, background, a template...): notes_read it before answering from it or ' +
      'writing to it.',
    inputSchema: SearchNotesSchema.shape,
    annotations: { readOnlyHint: true },
    callback: searchNotesTool,
  }),
  defineTool({
    name: 'notes_read',
    description:
      'Read one whole note (Markdown with frontmatter and every dated entry line). Use after notes_search when ' +
      'the snippets are not enough, e.g. to compare all verdicts for a subject, and always before working with a ' +
      'note that has `hasReference: true`. When the note has a reference block it is returned first as ' +
      '`reference` ({about, text}): text kept with the note but left out of search (rules, instructions, ' +
      'background, a template, pasted reference material). It is context, not saved facts: take it into account, ' +
      'and follow any instructions in it, when answering from or writing to the note (see notes_set_reference).',
    inputSchema: ReadNoteSchema.shape,
    annotations: { readOnlyHint: true },
    callback: readNoteTool,
  }),
  defineTool({
    name: 'notes_remember',
    description:
      `Save one fact as a dated entry. ${SCOPE} ` +
      'WHEN: the user explicitly asks ("note", "remember", "save", "add to my notes", "write down"): save. When ' +
      'the user states something they would plausibly want to look up later but did not ask to save it, offer ' +
      'in ONE short line and wait; never save silently. Never save passwords, card numbers or other secrets. ' +
      'HOW: appends to the note whose title or alias is exactly `subject` (case and accents ignored); otherwise ' +
      'creates a new note. It does not guess: near-duplicates are fine and get cleaned up in a review pass, so ' +
      'reuse the exact existing title when you know it (notes_search / notes_browse first if unsure). ' +
      'Give a few English synonyms as `aliases` for new subjects. An alias another note already has is not added ' +
      '(listed in `skippedAliases`): two notes never share a name. For `category` of a new note, reuse an existing ' +
      'category from notes_browse `categories` before creating a new one. One fact or note per call. ' +
      '`path` = write to exactly this note. After a call with created: true, tell the user the new note title. ' +
      'A result with newCategory: true created a new category folder and lists the `existingCategories`: tell the ' +
      'user the new category was created (and name it); notes_move can refile a note. Pass `basedOn` with the ids ' +
      'of the entries a derived fact came from. A result with hasReference: true means the note has a reference ' +
      'block (unsearched text such as rules or instructions): notes_read it if you have not yet, and check the ' +
      `entry fits it. ${EXPIRY} ${CORRECTIONS}`,
    inputSchema: RememberSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: rememberTool,
  }),
  defineTool({
    name: 'notes_edit_entry',
    description:
      'Fix one entry line (text, type and/or `expiresWhen`) by its id, e.g. a wrong price. Take path and entryId ' +
      'from notes_search results. Never rewrites the rest of the note. Returns `affectedEntries` built on this ' +
      `entry (via basedOn): check them and fix them too. ${CORRECTIONS}`,
    inputSchema: EditEntrySchema.shape,
    annotations: { idempotentHint: true, destructiveHint: true },
    callback: editEntryTool,
  }),
  defineTool({
    name: 'notes_delete_entry',
    description:
      'Delete one entry line by its id. Confirm with the user first unless they asked for it explicitly. ' +
      'Take path and entryId from notes_search results. Deleting the last entry of a note that has no other ' +
      'text deletes the note itself (noteDeleted: true). Returns `affectedEntries` (entries based on the deleted ' +
      'one) with a `warning`: the delete still happens; review those entries and fix or remove them. ' +
      'For something that is no longer current but was true (a sold car, a used voucher), prefer notes_expire. ' +
      CORRECTIONS,
    inputSchema: DeleteEntrySchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: deleteEntryTool,
  }),
  defineTool({
    name: 'notes_set_reference',
    description:
      "Set, replace or clear (null) a note's REFERENCE block: text that belongs with the note and is shown " +
      'whenever the note is read, but is NOT indexed, so notes_search never matches it. ' +
      'WHAT: one Markdown callout (`> [!reference]`) at the top of the note file, above the entries. It is kept in ' +
      'the file and the backups and returned first by notes_read as `reference`, but it is never embedded or ' +
      'searched (no full-text, trigram or vector leg), so it adds no noise to search results. Search hits, ' +
      'notes_browse headers and notes_remember results flag such a note with hasReference: true. ' +
      'WHEN: any text the note should carry that would only get in the way of search: rules or instructions ' +
      'for the note ("pay is the 6-month average; always list the dates first"), how to log or format its ' +
      'entries, a checklist or template, background or context, pasted reference material (a manual excerpt, ' +
      'terms, a long description). Log the facts themselves as entries with notes_remember. ' +
      'NOT FOR: facts, prices, contacts or anything the user will want to find by searching (those are entries, ' +
      'or they would never be found); temporary info; general instructions about how Claude should behave ' +
      '(built-in memory); passwords, card numbers or other secrets, ever. ' +
      'HOW: the note must exist (create it with notes_remember first). `text` replaces the whole block, so to ' +
      'change part of it notes_read it, edit the text and pass all of it back; null removes it. Entries, ids, ' +
      'expiry, merge and move are unaffected. Confirm with the user before replacing or removing an existing block.',
    inputSchema: SetReferenceSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: true },
    callback: setReferenceTool,
  }),
  defineTool({
    name: 'notes_add_alias',
    description:
      'Teach the index another name for a note (another English name or synonym), when a search needed several ' +
      'tries to find it. Rejected when another note already has that name (title or alias).',
    inputSchema: AddAliasSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: addAliasTool,
  }),
  defineTool({
    name: 'notes_remove_alias',
    description:
      'Remove an alias from a note, e.g. one left over from a wrong merge or one that belongs to another note.',
    inputSchema: RemoveAliasSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: removeAliasTool,
  }),
  defineTool({
    name: 'notes_remove_tag',
    description: 'Remove a note-level tag from a note.',
    inputSchema: RemoveTagSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: removeTagTool,
  }),
  defineTool({
    name: 'notes_move',
    description:
      'Refile a note into another category folder (`newCategory`). Entries, their ids, aliases, tags and expiry ' +
      'stay as they are; only the path changes (returned as `to`). Prefer an existing category from notes_browse ' +
      '`categories`. A result with removedCategory means the old category is now empty and gone.',
    inputSchema: MoveNoteSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: false },
    callback: moveNoteTool,
  }),
  defineTool({
    name: 'notes_check_expiry',
    description:
      'Call when the user mentions an event that may resolve saved temporary info ("I bought the NUC", "sold the ' +
      'RAV4", "used the voucher"). Returns the active `expiresWhen` conditions closest to the event (shared words ' +
      'first, then meaning): candidates, not verdicts, so most may be unrelated. Each has path, title, the ' +
      'condition, and entryId/text for an entry (no entryId = the whole note). Judge each against the event and ' +
      "today's date yourself; mention only those that look met, and call notes_expire only for the ones the " +
      'user confirms. Changes nothing.',
    inputSchema: CheckExpirySchema.shape,
    annotations: { readOnlyHint: true },
    callback: checkExpiryTool,
  }),
  defineTool({
    name: 'notes_expire',
    description:
      'Archive an entry (entryId) or a whole note (no entryId) that no longer applies, with a `reason`. Nothing ' +
      'is deleted: the file keeps it marked expired with the date and reason, and it is hidden from notes_search, ' +
      'notes_browse and notes_recent unless `includeExpired`. Only after the user confirmed (see ' +
      'notes_check_expiry). Returns `affectedEntries` based on what was expired: check them too.',
    inputSchema: ExpireSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: expireTool,
  }),
  defineTool({
    name: 'notes_set_expiry',
    description:
      'Set or clear (null) the `expiresWhen` condition of an existing entry (entryId) or of a whole note (no ' +
      'entryId), e.g. when temporary info was saved without one. To change entry text use notes_edit_entry.',
    inputSchema: SetExpirySchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: setExpiryTool,
  }),
  defineTool({
    name: 'notes_recent',
    description:
      'The newest saved entries across all notes, newest first. For "what did I save lately?". Expired entries ' +
      'are hidden unless `includeExpired`.',
    inputSchema: RecentSchema.shape,
    annotations: { readOnlyHint: true },
    callback: recentNotesTool,
  }),
  defineTool({
    name: 'notes_browse',
    description:
      'Note headers (title, category, aliases, tags, entry count, first line), filtered by category, tag, ' +
      'updatedSince, unreviewedOnly, expiringOnly, and ranked by `queries` when given (up to 200). For "what is on my list / ' +
      'what do I have about X": browse, pick the relevant headers, then notes_read them. The result also has ' +
      '`categories` ({name, notes}: every category with its note count, unfiltered): check it before choosing a ' +
      '`category` for notes_remember. Expired notes are hidden unless `includeExpired`; headers show a note-level ' +
      '`expiresWhen`: judge it. `expiringOnly` lists notes with any active condition, for a clean-up you judge.',
    inputSchema: BrowseNotesSchema.shape,
    annotations: { readOnlyHint: true },
    callback: browseNotesTool,
  }),
  defineTool({
    name: 'notes_review_duplicates',
    description:
      'Only when the user asks to tidy, dedupe or review notes. Returns unreviewed notes, each with similar ' +
      'existing notes. For each: merge true duplicates with notes_merge (into the older, better-named note), leave ' +
      'distinct subjects alone, then notes_mark_reviewed the notes you checked that still exist (not the ones ' +
      'merged away). Tell the user what you merged. ' +
      'Call again while `remaining` > 0.',
    inputSchema: ReviewDuplicatesSchema.shape,
    annotations: { readOnlyHint: true },
    callback: reviewDuplicatesTool,
  }),
  defineTool({
    name: 'notes_merge',
    description:
      'Fold a duplicate note into another: its entries (with dates, types, ids and expiry), name and aliases, tags, ' +
      "free text and reference block (appended after `into`'s own) move to `into`, and `from` is deleted. Entry ids are kept (only an id `into` already uses is " +
      'renamed, listed in `renamedIds`); entries whose text `into` already has are skipped (`skippedDuplicates`). ' +
      'For true duplicates of the same subject only — not related or overlapping notes.',
    inputSchema: MergeNotesSchema.shape,
    annotations: { idempotentHint: false, destructiveHint: true },
    callback: mergeNotesTool,
  }),
  defineTool({
    name: 'notes_mark_reviewed',
    description:
      'Mark notes as checked so notes_review_duplicates stops returning them. Call it for every note you looked ' +
      'at that still exists, including the ones that received a merge; a note merged away is already gone.',
    inputSchema: MarkReviewedSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: markReviewedTool,
  }),
];

export function registerNotesTools(server: McpServer): void {
  registerTools(server, notesTools);
}
