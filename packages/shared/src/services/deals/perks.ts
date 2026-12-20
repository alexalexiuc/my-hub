/**
 * Perks: discounts a user gets by belonging to a program (a bank card, a club, an employer…), read from the deals
 * export's `perks.json`. The gatherer lists every program it collects; each user follows the ones they belong to and
 * only sees offers of those.
 *
 * Exports:
 *   readPerksFile          — perks.json, version-checked
 *   matchPerkOffers        — offers of the followed programs, best % per offer, optional word query (pure)
 *   getPerkPrograms        — every available program, which ones the user follows
 *   setPerkPrograms        — follow / unfollow programs (by id or name)
 *   getPerkDiscounts       — the user's discounts, or the program list when they follow none
 *   deleteAllUserPerkData  — "Delete all my data"
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/client';
import { dealsPerkMemberships } from '../../db/schema/deals';
import {
  DEALS_PERK_MAX_PROGRAMS,
  DEALS_PERKS_VERSION,
  PerkOfferKinds,
  type PerkOfferKind,
} from '../../constants/deals';
import { UserInputError } from '../../utils/errors';
import { z } from 'zod';
import { dealWords } from '../shopping-lists/deal-watch';
import { exportAgeWarnings, findByIdOrName, readExportJson } from './export';

const perkProgramSchema = z.object({
  id: z.string(),
  provider: z.string(),
  /** bank-card | membership | loyalty | employer | other (defined by the gatherer) */
  kind: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  offers: z.number(),
});

const perkOfferSchema = z.object({
  id: z.string(),
  /** partner: a standing discount at a place; campaign: time-limited */
  kind: z.enum(PerkOfferKinds),
  title: z.string(),
  category: z.string().nullable(),
  programs: z.array(z.object({ program: z.string(), pct: z.number().nullable() })),
  /** As printed, for every program: "-7% Pudra Card; -5% Business Card" */
  discount: z.string().nullable(),
  conditions: z.string().nullable(),
  description: z.string().nullable(),
  addresses: z.array(z.string()),
  website: z.string().nullable(),
  url: z.string(),
  validTo: z.string().nullable(),
});

/** The shape of `perks.json`; the export is written outside my-hub, so it is checked on every read. */
const perksFileSchema = z.object({
  version: z.number(),
  generatedOn: z.string(),
  programs: z.array(perkProgramSchema),
  offers: z.array(perkOfferSchema),
});

export type PerkProgram = z.infer<typeof perkProgramSchema>;
export type PerkOffer = z.infer<typeof perkOfferSchema>;
export type PerksFile = z.infer<typeof perksFileSchema>;

/** An offer as one user sees it: the best % among their programs and which of their programs give it. */
export type UserPerkOffer = {
  title: string;
  kind: PerkOfferKind;
  category: string | null;
  pct: number | null;
  via: string[];
  conditions: string | null;
  validTo: string | null;
  url: string;
  addresses?: string[];
  website?: string | null;
  about?: string | null;
  allPrograms?: string | null;
};

export type PerkProgramsView = {
  generatedOn: string;
  following: { id: string; name: string }[];
  programs: (PerkProgram & { following: boolean })[];
  warnings: string[];
};

export type PerkDiscounts = {
  generatedOn: string;
  following: { id: string; name: string }[];
  query: string | null;
  total: number;
  categories: { category: string; offers: number }[];
  offers: UserPerkOffer[];
  /** Only when the user follows no program the export still lists: what they could follow. */
  availablePrograms?: { id: string; name: string; provider: string; kind: string }[];
  warnings: string[];
};

/** Offers listed without the long fields when there are more than this and no query narrows them. */
const COMPACT_ABOVE = 25;

/** Reads and version-checks the export's perks.json. */
export function readPerksFile(dir: string): Promise<PerksFile> {
  return readExportJson<PerksFile>(
    dir,
    'perks.json',
    DEALS_PERKS_VERSION,
    'Perks export',
    'Discount programs are not available on this server yet (no perks export found).',
    perksFileSchema,
  );
}

function baseWarnings(file: PerksFile, followed: readonly string[], today: string): string[] {
  const warnings = exportAgeWarnings('perks export', file.generatedOn, today, 'some discounts may have changed');
  const known = new Set(file.programs.map(p => p.id));
  const gone = followed.filter(id => !known.has(id));
  if (gone.length) warnings.push(`No longer gathered (followed, but no data): ${gone.join(', ')}.`);
  return warnings;
}

/**
 * The offers of `followed` programs still valid on `today`, each with the best % among those programs, sorted by %
 * (campaigns first). `query` keeps offers whose title, category, description, addresses or website contain every
 * word of it (case and diacritics ignored, word prefixes match). Pure.
 */
export function matchPerkOffers(
  file: Pick<PerksFile, 'programs' | 'offers'>,
  followed: readonly string[],
  today: string,
  query?: string,
): (PerkOffer & { pct: number | null; via: string[] })[] {
  const names = new Map(file.programs.map(p => [p.id, p.name]));
  const mineIds = new Set(followed);
  const want = query ? dealWords(query) : [];
  return file.offers
    .filter(o => !o.validTo || o.validTo >= today)
    .flatMap(o => {
      const mine = o.programs.filter(p => mineIds.has(p.program));
      if (!mine.length) return [];
      if (want.length) {
        const words = dealWords(
          [o.title, o.category, o.description, o.addresses.join(' '), o.website].filter(Boolean).join(' '),
        );
        if (!want.every(w => words.some(x => x.startsWith(w)))) return [];
      }
      const pcts = mine.map(p => p.pct).filter((p): p is number => p !== null);
      const pct = pcts.length ? Math.max(...pcts) : null;
      const via = mine.filter(p => p.pct === pct).map(p => names.get(p.program) ?? p.program);
      return [{ ...o, pct, via }];
    })
    .sort(
      (a, b) =>
        Number(b.kind === PerkOfferKinds.Campaign) - Number(a.kind === PerkOfferKinds.Campaign) ||
        (b.pct ?? 0) - (a.pct ?? 0) ||
        a.title.localeCompare(b.title),
    );
}

async function followedIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ programId: dealsPerkMemberships.programId })
    .from(dealsPerkMemberships)
    .where(eq(dealsPerkMemberships.userId, userId));
  return rows.map(r => r.programId);
}

/** The export and the user's followed program ids, read in parallel. */
const loadPerks = (dir: string, userId: string) => Promise.all([readPerksFile(dir), followedIds(userId)]);

const followingView = (file: PerksFile, ids: readonly string[]) => {
  const names = new Map(file.programs.map(p => [p.id, p.name]));
  return ids.map(id => ({ id, name: names.get(id) ?? id }));
};

function programsView(file: PerksFile, ids: readonly string[], today: string): PerkProgramsView {
  const followed = new Set(ids);
  return {
    generatedOn: file.generatedOn,
    following: followingView(file, ids),
    programs: file.programs.map(p => ({ ...p, following: followed.has(p.id) })),
    warnings: baseWarnings(file, ids, today),
  };
}

/** Every program the export offers, with the ones the user follows marked. */
export async function getPerkPrograms(dir: string, userId: string, today: string): Promise<PerkProgramsView> {
  const [file, ids] = await loadPerks(dir, userId);
  return programsView(file, ids, today);
}

/** Finds programs by id or name (case-insensitive); unknown ones are a user error listing the available ones. */
function resolvePrograms(file: PerksFile, wanted: readonly string[]): string[] {
  const found = wanted.map(w => findByIdOrName(file.programs, w));
  const unknown = wanted.filter((_, i) => !found[i]);
  if (unknown.length) {
    throw new UserInputError(
      `Unknown discount program: ${unknown.join(', ')}. Available: ${file.programs.map(p => `${p.name} (${p.id})`).join(', ')}.`,
    );
  }
  return [...new Set(found.map(p => p!.id))];
}

/**
 * Follow and / or unfollow programs (ids or names from `perks.json`). Unfollowing works for ids the export no
 * longer lists too. Returns the updated program view.
 */
export async function setPerkPrograms(
  dir: string,
  userId: string,
  change: { follow?: string[]; unfollow?: string[] },
  today: string,
): Promise<PerkProgramsView> {
  const [file, current] = await loadPerks(dir, userId);
  const follow = resolvePrograms(file, change.follow ?? []);
  // An unfollow names an export program, or a followed id the export no longer lists; anything else changes nothing.
  const followedNow = current.map(id => ({ id, name: id }));
  const notFollowed: string[] = [];
  const unfollow = new Set<string>();
  for (const u of change.unfollow ?? []) {
    const id = (findByIdOrName(file.programs, u) ?? findByIdOrName(followedNow, u))?.id;
    if (id) unfollow.add(id);
    if (!id || (!current.includes(id) && !follow.includes(id))) notFollowed.push(u);
  }
  const ids = [...new Set([...current, ...follow])].filter(id => !unfollow.has(id));
  if (ids.length > DEALS_PERK_MAX_PROGRAMS) {
    throw new UserInputError(`At most ${DEALS_PERK_MAX_PROGRAMS} programs can be followed.`);
  }
  await db.transaction(async tx => {
    if (unfollow.size) {
      await tx
        .delete(dealsPerkMemberships)
        .where(and(eq(dealsPerkMemberships.userId, userId), inArray(dealsPerkMemberships.programId, [...unfollow])));
    }
    const add = follow.filter(id => !unfollow.has(id));
    if (add.length) {
      await tx
        .insert(dealsPerkMemberships)
        .values(add.map(programId => ({ userId, programId })))
        .onConflictDoNothing();
    }
  });
  const view = programsView(file, ids, today);
  if (notFollowed.length) view.warnings.push(`Not followed, so nothing was removed: ${notFollowed.join(', ')}.`);
  return view;
}

/**
 * The user's discounts: offers of the programs they follow, best % first, campaigns on top. With many offers and no
 * query only the short fields are returned (plus a count per category) so a broad look stays small; a query
 * returns full details. A user who follows nothing (still listed) gets no offers, only the programs they could follow.
 */
export async function getPerkDiscounts(
  dir: string,
  userId: string,
  input: { query?: string; kind?: PerkOfferKind },
  today: string,
): Promise<PerkDiscounts> {
  const [file, ids] = await loadPerks(dir, userId);
  const warnings = baseWarnings(file, ids, today);
  const base = { generatedOn: file.generatedOn, following: followingView(file, ids), query: input.query ?? null };
  const known = new Set(file.programs.map(p => p.id));
  if (!ids.some(id => known.has(id))) {
    return {
      ...base,
      total: 0,
      categories: [],
      offers: [],
      availablePrograms: file.programs.map(({ id, name, provider, kind }) => ({ id, name, provider, kind })),
      warnings: [
        ...warnings,
        'The user follows no discount programs, so none are shown. Mention the available programs only if relevant; ' +
          'follow one with perks_manage_programs once the user says they belong to it.',
      ],
    };
  }
  const matched = matchPerkOffers(file, ids, today, input.query).filter(o => !input.kind || o.kind === input.kind);
  const categories = new Map<string, number>();
  for (const o of matched) {
    const category = o.category ?? 'Other';
    categories.set(category, (categories.get(category) ?? 0) + 1);
  }
  const narrowed = !!input.query && dealWords(input.query).length > 0;
  if (input.query && !narrowed) warnings.push(`The query "${input.query}" has no words to search for; it was ignored.`);
  const compact = !narrowed && matched.length > COMPACT_ABOVE;
  const offers: UserPerkOffer[] = matched.map(o => {
    const row: UserPerkOffer = {
      title: o.title,
      kind: o.kind,
      category: o.category,
      pct: o.pct,
      via: o.via,
      conditions: o.conditions,
      validTo: o.validTo,
      url: o.url,
    };
    if (compact && o.kind !== PerkOfferKinds.Campaign) return row;
    return { ...row, addresses: o.addresses, website: o.website, about: o.description, allPrograms: o.discount };
  });
  if (compact) {
    warnings.push(
      `${matched.length} offers: details (addresses, description, terms) are left out; pass a query (place, category ` +
        'or area) to get them.',
    );
  }
  return {
    ...base,
    total: matched.length,
    categories: [...categories].map(([category, n]) => ({ category, offers: n })).sort((a, b) => b.offers - a.offers),
    offers,
    warnings,
  };
}

/** "Delete all my data": the programs the user follows. Returns how many were removed. */
export async function deleteAllUserPerkData(userId: string): Promise<number> {
  const rows = await db
    .delete(dealsPerkMemberships)
    .where(eq(dealsPerkMemberships.userId, userId))
    .returning({ programId: dealsPerkMemberships.programId });
  return rows.length;
}
