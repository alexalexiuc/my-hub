/**
 * Read-only access to the supermarket deals export (see constants/deals.ts).
 *
 * Exports:
 *   getDealsOverview — what the export holds: freshness, groups, shops with their groups, valid catalogues
 *   getDealsMarket   — which shops and region the export covers, for the texts Claude reads
 *   readDealsIndex   — index.json, version-checked
 *   readExportJson   — any versioned JSON file of the export (index.json, perks.json)
 *   exportAgeWarnings — the "export is N days old" warning
 *   findByIdOrName   — an export entry (shop, program) by id or display name
 *   dealsFilePath    — a file listed in the index, resolved safely inside the export folder
 *   getDealsOffers   — the Markdown offer tables for chosen product groups, optionally limited to some shops and to
 *                      offers still valid on the day the user shops (`neededBy`)
 *
 * Only files listed in `index.json` are ever read, so callers can't reach other paths.
 */
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { join, relative, resolve } from 'node:path';
import { DEALS_INDEX_VERSION, DEALS_STALE_AFTER_DAYS } from '../../constants/deals';
import { UserInputError } from '../../utils/errors';
import { daysBetweenDateStr } from '../../utils/weight-goal';

/** One `## heading` block of a group file: the offers of one catalogue (or Kaufland validity window). */
type Section = {
  heading: string;
  catalogue: string;
  validFrom: string | null;
  validTo: string | null;
  items: number;
};

/** The gatherer's estimate of when a shop's next regular catalogue starts. */
export type NextCatalogue = { expected: string; basis: string };

type IndexFile = {
  version: number;
  generatedOn: string;
  generatedAt: string;
  /** Added after format v1 shipped: older exports lack it. Checked by `marketSchema`, not trusted as typed. */
  market?: unknown;
  groups: { id: string; label: string }[];
  shops: {
    id: string;
    name: string;
    /** Added after format v1 shipped: older exports lack it. */
    nextCatalogue?: NextCatalogue | null;
    groups: { group: string; items: number; file: string; sections?: Section[] }[];
  }[];
  catalogues: {
    shop: string;
    shopName: string;
    title: string;
    validFrom: string | null;
    validTo: string | null;
    items: number;
    url: string | null;
  }[];
};

/** Where the export's offers come from. A detail the export doesn't give is null. */
export type DealsMarket = {
  /** Country or area, e.g. "Moldova". */
  region: string | null;
  /** Currency of every price, e.g. "MDL". */
  currency: string | null;
  /** Language product names are printed in, e.g. "Romanian". */
  language: string | null;
  /** Display names of the shops with offers or a current catalogue. */
  shops: string[];
};

export type DealsOverview = {
  generatedOn: string;
  groups: { id: string; label: string }[];
  shops: {
    id: string;
    name: string;
    nextCatalogue: NextCatalogue | null;
    groups: { group: string; items: number }[];
  }[];
  catalogues: IndexFile['catalogues'];
  warnings: string[];
};

export type DealsOffers = {
  generatedOn: string;
  neededBy: string | null;
  files: { shop: string; group: string; items: number; markdown: string }[];
  warnings: string[];
};

/**
 * Reads and version-checks a JSON file of the export, and checks its shape against `schema` when given. A missing
 * file is a `UserInputError` with `missing`; unreadable JSON, another format version or a shape `schema` rejects is
 * one naming `label`.
 */
export async function readExportJson<T extends { version: number }>(
  dir: string,
  file: string,
  version: number,
  label: string,
  missing: string,
  schema?: z.ZodType<T>,
): Promise<T> {
  let raw: string;
  try {
    raw = await readFile(join(dir, file), 'utf8');
  } catch {
    throw new UserInputError(missing);
  }
  let parsed: T;
  try {
    parsed = JSON.parse(raw) as T;
  } catch {
    throw new UserInputError(`${label} (${file}) is not valid JSON; it may be mid-write, try again later.`);
  }
  if (parsed?.version !== version) {
    throw new UserInputError(`${label} has format version ${parsed?.version}; this server reads ${version}.`);
  }
  if (!schema) return parsed;
  const checked = schema.safeParse(parsed);
  if (!checked.success) {
    const issue = checked.error.issues[0]!;
    throw new UserInputError(
      `${label} (${file}) is malformed at ${issue.path.join('.') || 'top level'}: ${issue.message}.`,
    );
  }
  return checked.data;
}

/** Reads and version-checks the export's index.json. */
export function readDealsIndex(dir: string): Promise<IndexFile> {
  return readExportJson<IndexFile>(
    dir,
    'index.json',
    DEALS_INDEX_VERSION,
    'Deals export',
    'Deals data is not available on this server yet (no export found).',
  );
}

/** One short line: these values go into the MCP server instructions, so nothing longer is let through. */
const marketDetail = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\r\n]+$/)
  .nullable()
  .catch(null);
const marketSchema = z
  .object({ region: marketDetail, currency: marketDetail, language: marketDetail })
  .catch({ region: null, currency: null, language: null });

/**
 * The shops and region the export covers. my-hub keeps no copy of these (another region has other shops), so
 * whatever names them reads them here. Shops that only have a catalogue without read offers count too.
 */
export async function getDealsMarket(dir: string): Promise<DealsMarket> {
  const index = await readDealsIndex(dir);
  const names = [...index.shops.map(s => s.name), ...index.catalogues.map(c => c.shopName)];
  const shops = [...new Set(names)].filter(name => marketDetail.parse(name) !== null);
  return { ...marketSchema.parse(index.market), shops: shops.sort((a, b) => a.localeCompare(b)) };
}

/** Resolves an index entry inside `dir`; an absolute path or one climbing out of it is refused. */
export function dealsFilePath(dir: string, file: string): string {
  const full = resolve(dir, file);
  const rel = relative(resolve(dir), full);
  if (!rel || rel.startsWith('..') || resolve(rel) === rel) {
    throw new UserInputError(`Deals export lists an invalid file path: ${file}`);
  }
  return full;
}

/**
 * The warning for an export older than `DEALS_STALE_AFTER_DAYS` on `today`, e.g. `label` "deals export",
 * `changed` "some offers may have ended or changed".
 */
export function exportAgeWarnings(label: string, generatedOn: string, today: string, changed: string): string[] {
  const age = daysBetweenDateStr(generatedOn, today);
  return age > DEALS_STALE_AFTER_DAYS ? [`The ${label} is ${age} days old (from ${generatedOn}); ${changed}.`] : [];
}

const freshnessWarnings = (index: IndexFile, today: string) =>
  exportAgeWarnings('deals export', index.generatedOn, today, 'some offers may have ended or changed');

/** Finds an export entry (shop, program…) by id or display name, case-insensitively ("Local" → local-discounter). */
export function findByIdOrName<T extends { id: string; name: string }>(
  list: readonly T[],
  wanted: string,
): T | undefined {
  const w = wanted.trim().toLowerCase();
  return list.find(x => x.id.toLowerCase() === w || x.name.toLowerCase() === w);
}

/**
 * Summary of the deals export: when it was made, the product groups, each shop's groups with item counts and the
 * catalogues still valid on `today` (YYYY-MM-DD), with links. Each shop carries the gatherer's estimate of its next
 * catalogue (null when it can't tell), so the user can be told to wait for it.
 */
export async function getDealsOverview(dir: string, today: string): Promise<DealsOverview> {
  const index = await readDealsIndex(dir);
  return {
    generatedOn: index.generatedOn,
    groups: index.groups,
    shops: index.shops.map(s => ({
      id: s.id,
      name: s.name,
      nextCatalogue: s.nextCatalogue ?? null,
      groups: s.groups.map(g => ({ group: g.group, items: g.items })),
    })),
    catalogues: index.catalogues.filter(c => !c.validTo || c.validTo >= today),
    warnings: freshnessWarnings(index, today),
  };
}

/** Is a section's offer valid on `day`? Open ends count as valid. */
const validOn = (sec: Section, day: string) =>
  (!sec.validFrom || sec.validFrom <= day) && (!sec.validTo || sec.validTo >= day);

/**
 * Keeps only the `## ` sections of a group file that are valid on `day`, counting what was dropped. Sections the index
 * has no dates for are kept. Returns null when nothing is left.
 */
function filterSections(
  markdown: string,
  sections: Section[],
  day: string,
): { markdown: string | null; endedItems: number; laterItems: number } {
  const meta = new Map(sections.map(sec => [sec.heading, sec]));
  const blocks = markdown.split(/\n(?=## )/);
  const [head, ...rest] = blocks;
  let endedItems = 0;
  let laterItems = 0;
  const kept = rest.filter(block => {
    const heading = (block.split('\n', 1)[0] ?? '').slice(3).trim();
    const sec = meta.get(heading);
    if (!sec || validOn(sec, day)) return true;
    if (sec.validTo && sec.validTo < day) endedItems += sec.items;
    else laterItems += sec.items;
    return false;
  });
  return { markdown: kept.length ? [head, ...kept].join('\n') : null, endedItems, laterItems };
}

/**
 * Markdown offer tables for the given product groups, one per shop that has offers in that group. `shops` (ids or
 * names) limits the result. Groups and shops come from the export's index.json; unknown ones are a user error listing
 * the known ones, and groups a chosen shop has no offers in become warnings. With `neededBy` (YYYY-MM-DD, the day the
 * user shops), offers not valid on that day are left out, with a warning per shop naming its expected next catalogue.
 */
export async function getDealsOffers(
  dir: string,
  query: { groups: string[]; shops?: string[]; neededBy?: string },
  today: string,
): Promise<DealsOffers> {
  const { neededBy } = query;
  if (neededBy && neededBy < today) {
    throw new UserInputError(`neededBy (${neededBy}) is in the past; today is ${today}.`);
  }
  const index = await readDealsIndex(dir);
  const warnings = freshnessWarnings(index, today);
  // Groups are whatever the gatherer exports; an unknown one is answered with the current list.
  const groups = query.groups.map(g => g.trim().toLowerCase());
  const unknownGroups = groups.filter(g => !index.groups.some(x => x.id === g));
  if (unknownGroups.length) {
    throw new UserInputError(
      `Unknown product group: ${unknownGroups.join(', ')}. Groups: ${index.groups.map(g => `${g.id} (${g.label})`).join(', ')}.`,
    );
  }
  let { shops } = index;
  if (query.shops?.length) {
    const unknown = query.shops.filter(s => !findByIdOrName(index.shops, s));
    if (unknown.length) {
      throw new UserInputError(
        `Unknown shop: ${unknown.join(', ')}. Known shops: ${index.shops.map(s => `${s.name} (${s.id})`).join(', ')}.`,
      );
    }
    shops = query.shops.map(s => findByIdOrName(index.shops, s)!);
  }

  const files: DealsOffers['files'] = [];
  let undated = false;
  for (const shop of shops) {
    let ended = 0;
    let later = 0;
    for (const group of groups) {
      const entry = shop.groups.find(g => g.group === group);
      if (!entry) {
        if (query.shops?.length) warnings.push(`${shop.name} has no current offers in ${group}.`);
        continue;
      }
      let markdown: string | null = await readFile(dealsFilePath(dir, entry.file), 'utf8');
      let { items } = entry;
      if (neededBy && entry.sections) {
        const f = filterSections(markdown, entry.sections, neededBy);
        ({ markdown } = f);
        ended += f.endedItems;
        later += f.laterItems;
        items -= f.endedItems + f.laterItems;
      } else if (neededBy) undated = true;
      if (markdown) files.push({ shop: shop.name, group, items, markdown });
    }
    if (ended) {
      const next = shop.nextCatalogue;
      warnings.push(
        `${ended} ${shop.name} offers end before ${neededBy} and were left out; ` +
          (next
            ? `a new ${shop.name} catalogue is likely around ${next.expected} (estimate: ${next.basis}).`
            : `a new ${shop.name} catalogue is likely by then.`),
      );
    }
    if (later) warnings.push(`${later} ${shop.name} offers only start after ${neededBy} and were left out.`);
  }
  if (undated) warnings.push(`This export has no per-catalogue dates, so offers were not filtered by ${neededBy}.`);
  return { generatedOn: index.generatedOn, neededBy: neededBy ?? null, files, warnings };
}
