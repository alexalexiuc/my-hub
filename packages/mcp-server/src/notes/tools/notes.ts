import { z } from 'zod';
import { DEFAULT_ENTRY_TYPE, ENTRY_TYPES, SYSTEM_CATEGORY } from '@my-hub/notes';
import { currentDateString, isIsoDateStr, omitUndefined } from '@my-hub/shared/utils';
import { yyyyMmDdSchema } from '../../shared/schemas';
import { toolResponse } from '../../shared/toolsUtils';
import type { ToolHandler } from '../../shared/types';
import { notesFor } from '../runtime';

const pathSchema = z
  .string()
  .trim()
  .describe('Note path as returned by notes_search / notes_browse ("<category>/<slug>.md").');
const entryIdSchema = z
  .string()
  .trim()
  .min(1)
  .describe('Entry id (the ^id of the line, without the caret), as returned in search results.');

const expiresWhenSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .describe(
    'Free-text condition that makes this obsolete, e.g. "Alex buys a mini PC", "voucher used or after 2026-12-31", ' +
      '"car sold". Write dates as YYYY-MM-DD: once that date passes the item counts as stale.',
  );
const includeExpiredSchema = z
  .boolean()
  .optional()
  .describe('Also return expired (archived) notes and entries. Default false: they are hidden.');

const ENTRY_TYPE_HELP =
  'note (anything general) | idea | fact | verdict (was it good?) | contact | price | how-to. ' +
  `System memory (servers, home automation, software setups; category "${SYSTEM_CATEGORY}"): change (something done to a ` +
  'system; needs `undo`) | decision (what was chosen and why, what was rejected) | gotcha (a trap or caveat to ' +
  'remember next time).';

const undoSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .describe(
    'How to roll this back: the command, the script path (e.g. "scripts/foo.sh revert") or short steps; ' +
      '"none: <why>" when it cannot be undone. Required for type "change"; appended to the text as "Undo: ...".',
  );

// ---- notes_search -------------------------------------------------------------

export const SearchNotesSchema = z.object({
  queries: z
    .array(z.string().trim().min(1))
    .min(1)
    .max(5)
    .describe('2-4 phrasings of the same question: English synonyms and broader or narrower terms, no translations.'),
  category: z.string().trim().optional().describe('Restrict to one category folder.'),
  limit: z.number().int().min(1).max(20).optional().describe('Notes to return. Default 5.'),
  includeExpired: includeExpiredSchema,
});

export const searchNotesTool: ToolHandler<typeof SearchNotesSchema.shape> = async (input, { userId }) => {
  const notes = await notesFor(userId);
  const { hits, timings } = await notes.search(input);
  return toolResponse({ count: hits.length, hits, timings });
};

// ---- notes_read ---------------------------------------------------------------

export const ReadNoteSchema = z.object({ path: pathSchema });

/** Label sent with a reference block, so Claude treats it as context for the note rather than as saved facts. */
const REFERENCE_LABEL =
  'Reference text kept with this note but not indexed (never matched by search): e.g. rules, instructions, ' +
  'background or a template. Context, not saved facts: take it into account, and follow any instructions in it, ' +
  'when answering from or writing to this note. Also shown inside `content` as the `> [!reference]` callout.';

export const readNoteTool: ToolHandler<typeof ReadNoteSchema.shape> = async ({ path }, { userId }) => {
  const { reference, content } = await (await notesFor(userId)).read(path);
  return toolResponse({
    path,
    ...omitUndefined({ reference: reference === null ? undefined : { about: REFERENCE_LABEL, text: reference } }),
    content,
  });
};

// ---- notes_set_reference ------------------------------------------------------

export const SetReferenceSchema = z.object({
  path: pathSchema,
  text: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .nullable()
    .describe(
      'The whole reference block, replacing any existing one. Several lines are fine (Markdown: bullets, ' +
        'paragraphs, a template). null removes the block.',
    ),
});

export const setReferenceTool: ToolHandler<typeof SetReferenceSchema.shape> = async (
  { path, text },
  { userId, timezone },
) => toolResponse(await (await notesFor(userId)).setReference(path, text, { today: currentDateString(timezone) }));

// ---- notes_remember -----------------------------------------------------------

export const RememberSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1)
    .describe('What the note is about, as a short title: the thing the user will ask about later.'),
  text: z.string().trim().min(1).describe('One line: the fact itself. No newlines.'),
  type: z.enum(ENTRY_TYPES).optional().describe(`${ENTRY_TYPE_HELP} Default "${DEFAULT_ENTRY_TYPE}" when unsure.`),
  path: z
    .string()
    .trim()
    .optional()
    .describe('Write to exactly this note (appends, or creates it) instead of matching `subject`.'),
  category: z
    .string()
    .trim()
    .optional()
    .describe(
      'Folder for a NEW note. Reuse an existing category (notes_browse returns them with counts); create a new ' +
        'one only when none fits. Lowercase, one word, e.g. ideas, personal, work, reference, services, home, car, ' +
        `garden. Default "misc". System memory (changes, decisions, gotchas about servers and setups) goes in ` +
        `"${SYSTEM_CATEGORY}", never mixed into the user's personal categories.`,
    ),
  tags: z.array(z.string().trim().min(1)).max(10).optional().describe('Note-level tags.'),
  aliases: z
    .array(z.string().trim().min(1))
    .max(10)
    .optional()
    .describe('Other names for this subject (English synonyms) so later searches find it.'),
  date: yyyyMmDdSchema
    .refine(isIsoDateStr, 'Must be a real calendar date (YYYY-MM-DD)')
    .optional()
    .describe('When it happened (YYYY-MM-DD). Defaults to today.'),
  expiresWhen: expiresWhenSchema
    .optional()
    .describe(
      'Condition that makes THIS entry obsolete. Set it for temporary facts: candidates, listings, vouchers, ' +
        'offers, plans. E.g. "voucher used or after 2026-12-31". Dates as YYYY-MM-DD.',
    ),
  noteExpiresWhen: expiresWhenSchema
    .optional()
    .describe(
      'Condition that makes the WHOLE note obsolete (a candidates list, a plan), e.g. "Alex buys a mini PC". Set ' +
        'on the note, new or existing.',
    ),
  basedOn: z
    .array(entryIdSchema)
    .max(10)
    .optional()
    .describe(
      'Ids of the entries this fact was derived from (a total from a salary entry, a choice from a comparison). ' +
        'When one of them is later corrected or deleted, this entry is returned as affected so it can be fixed too.',
    ),
  undo: undoSchema.optional(),
});

export const rememberTool: ToolHandler<typeof RememberSchema.shape> = async (input, { userId, timezone }) => {
  const notes = await notesFor(userId);
  return toolResponse(await notes.remember({ ...input, date: input.date ?? currentDateString(timezone) }));
};

// ---- notes_edit_entry / notes_delete_entry / notes_add_alias --------------------

export const EditEntrySchema = z.object({
  path: pathSchema,
  entryId: entryIdSchema,
  text: z.string().trim().min(1).optional().describe('New text for the line (one line).'),
  type: z.enum(ENTRY_TYPES).optional().describe(`New type. ${ENTRY_TYPE_HELP}`),
  expiresWhen: expiresWhenSchema
    .nullable()
    .optional()
    .describe('Set the entry\'s expiry condition (e.g. "offer ends 2026-12-15"); null clears it.'),
  undo: undoSchema.optional().describe('Set or replace the entry\'s "Undo: ..." rollback clause.'),
});

// The service throws a UserInputError (a tool error) when nothing to change is given.
export const editEntryTool: ToolHandler<typeof EditEntrySchema.shape> = async (
  { path, entryId, text, type, expiresWhen, undo },
  { userId, timezone },
) =>
  toolResponse(
    await (
      await notesFor(userId)
    ).editEntry(path, entryId, omitUndefined({ text, type, expiresWhen, undo }), {
      today: currentDateString(timezone),
    }),
  );

export const DeleteEntrySchema = z.object({ path: pathSchema, entryId: entryIdSchema });

export const deleteEntryTool: ToolHandler<typeof DeleteEntrySchema.shape> = async (
  { path, entryId },
  { userId, timezone },
) => toolResponse(await (await notesFor(userId)).deleteEntry(path, entryId, { today: currentDateString(timezone) }));

export const AddAliasSchema = z.object({
  path: pathSchema,
  alias: z.string().trim().min(1).describe('Another name for the note, e.g. an English synonym.'),
});

export const addAliasTool: ToolHandler<typeof AddAliasSchema.shape> = async ({ path, alias }, { userId, timezone }) =>
  toolResponse(await (await notesFor(userId)).addAlias(path, alias, { today: currentDateString(timezone) }));

export const RemoveAliasSchema = z.object({
  path: pathSchema,
  alias: z.string().trim().min(1).describe('The alias to remove (case and accents ignored).'),
});

export const removeAliasTool: ToolHandler<typeof RemoveAliasSchema.shape> = async (
  { path, alias },
  { userId, timezone },
) => toolResponse(await (await notesFor(userId)).removeAlias(path, alias, { today: currentDateString(timezone) }));

export const RemoveTagSchema = z.object({
  path: pathSchema,
  tag: z.string().trim().min(1).describe('The note-level tag to remove (with or without #, case ignored).'),
});

export const removeTagTool: ToolHandler<typeof RemoveTagSchema.shape> = async ({ path, tag }, { userId, timezone }) =>
  toolResponse(await (await notesFor(userId)).removeTag(path, tag, { today: currentDateString(timezone) }));

// ---- notes_move -------------------------------------------------------------------

export const MoveNoteSchema = z.object({
  path: pathSchema,
  newCategory: z
    .string()
    .trim()
    .min(1)
    .describe('Target category folder: an existing one from notes_browse `categories` when one fits.'),
});

export const moveNoteTool: ToolHandler<typeof MoveNoteSchema.shape> = async ({ path, newCategory }, { userId }) =>
  toolResponse(await (await notesFor(userId)).move(path, newCategory));

// ---- notes_set_expiry / notes_check_expiry / notes_expire ---------------------------

export const SetExpirySchema = z.object({
  path: pathSchema,
  entryId: entryIdSchema.optional().describe('The entry to set the condition on. Omit for the whole note.'),
  expiresWhen: expiresWhenSchema.nullable().describe('The condition; null removes it.'),
});

export const setExpiryTool: ToolHandler<typeof SetExpirySchema.shape> = async (
  { path, entryId, expiresWhen },
  { userId, timezone },
) =>
  toolResponse(
    await (await notesFor(userId)).setExpiry(path, entryId, expiresWhen, { today: currentDateString(timezone) }),
  );

export const CheckExpirySchema = z.object({
  event: z
    .string()
    .trim()
    .min(1)
    .describe('What just happened, in English, e.g. "I bought a mini PC", "sold the RAV4", "used the Miele voucher".'),
  limit: z.number().int().min(1).max(20).optional().describe('Candidates to return. Default 5.'),
});

export const checkExpiryTool: ToolHandler<typeof CheckExpirySchema.shape> = async ({ event, limit }, { userId }) => {
  const candidates = await (await notesFor(userId)).checkExpiry(event, omitUndefined({ limit }));
  return toolResponse({ count: candidates.length, candidates });
};

export const ExpireSchema = z.object({
  path: pathSchema,
  entryId: entryIdSchema.optional().describe('The entry to expire. Omit to expire the whole note.'),
  reason: z.string().trim().min(1).max(300).describe('Why it no longer applies, e.g. "bought a NUC8 on 2026-11-28".'),
});

export const expireTool: ToolHandler<typeof ExpireSchema.shape> = async (
  { path, entryId, reason },
  { userId, timezone },
) => toolResponse(await (await notesFor(userId)).expire(path, entryId, reason, { today: currentDateString(timezone) }));

// ---- notes_recent / notes_browse -------------------------------------------------

export const RecentSchema = z.object({
  limit: z.number().int().min(1).max(50).optional().describe('How many entries. Default 10.'),
  includeExpired: includeExpiredSchema,
});

export const recentNotesTool: ToolHandler<typeof RecentSchema.shape> = async ({ limit, includeExpired }, { userId }) =>
  toolResponse({ entries: await (await notesFor(userId)).recent(limit ?? 10, omitUndefined({ includeExpired })) });

export const BrowseNotesSchema = z.object({
  queries: z
    .array(z.string().trim().min(1))
    .min(1)
    .max(5)
    .optional()
    .describe(
      '1-5 English phrasings (synonyms, broader or narrower terms) to rank the headers by relevance. Omit to list by category and title.',
    ),
  category: z.string().trim().optional().describe('Only this category folder.'),
  tag: z.string().trim().optional().describe('Only notes with this tag.'),
  updatedSince: yyyyMmDdSchema.optional().describe('Only notes updated on or after this date (YYYY-MM-DD).'),
  unreviewedOnly: z.boolean().optional().describe('Only notes not yet checked by a duplicate review.'),
  expiringOnly: z
    .boolean()
    .optional()
    .describe(
      'Only notes with an active `expiresWhen` condition (on the note or an entry). For a clean-up: notes_read ' +
        'them, judge each condition yourself, then notes_expire what the user confirms.',
    ),
  includeExpired: includeExpiredSchema,
  limit: z.number().int().min(1).max(200).optional().describe('Headers to return. Default 50.'),
});

export const browseNotesTool: ToolHandler<typeof BrowseNotesSchema.shape> = async (input, { userId }) => {
  const service = await notesFor(userId);
  const [notes, categories] = await Promise.all([service.browse(input), service.categories()]);
  return toolResponse({ count: notes.length, notes, categories });
};

// ---- notes_review_duplicates / notes_merge / notes_mark_reviewed -------------------

export const ReviewDuplicatesSchema = z.object({
  limit: z.number().int().min(1).max(20).optional().describe('Unreviewed notes per call. Default 5.'),
});

export const reviewDuplicatesTool: ToolHandler<typeof ReviewDuplicatesSchema.shape> = async ({ limit }, { userId }) =>
  toolResponse(await (await notesFor(userId)).reviewQueue({ limit: limit ?? 5, suggestions: 5 }));

export const MergeNotesSchema = z.object({
  from: pathSchema.describe('The duplicate note to fold in and delete.'),
  into: pathSchema.describe('The note that keeps everything (the older, better-named one).'),
});

export const mergeNotesTool: ToolHandler<typeof MergeNotesSchema.shape> = async ({ from, into }, { userId }) =>
  toolResponse(await (await notesFor(userId)).merge(from, into));

export const MarkReviewedSchema = z.object({
  paths: z.array(pathSchema).min(1).max(50).describe('Notes that were checked (merged away notes need not be listed).'),
});

export const markReviewedTool: ToolHandler<typeof MarkReviewedSchema.shape> = async ({ paths }, { userId }) =>
  toolResponse(await (await notesFor(userId)).markReviewed(paths));
