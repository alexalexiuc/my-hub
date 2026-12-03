/**
 * Read-only access to the supermarket deals export (see constants/deals.ts).
 *
 * Exports:
 *   getDealsOverview — what the export holds: freshness, groups, shops with their groups, valid catalogues
 *   getDealsOffers   — the Markdown offer tables for chosen product groups, optionally limited to some shops
 *
 * Only files listed in `index.json` are ever read, so callers can't reach other paths.
 */
import { readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { DEALS_INDEX_VERSION, DEALS_STALE_AFTER_DAYS } from '../../constants/deals';
import { UserInputError } from '../../utils/errors';

type IndexFile = {
  version: number;
  generatedOn: string;
  generatedAt: string;
  groups: { id: string; label: string }[];
  shops: { id: string; name: string; groups: { group: string; items: number; file: string }[] }[];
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

export type DealsOverview = {
  generatedOn: string;
  groups: { id: string; label: string }[];
  shops: { id: string; name: string; groups: { group: string; items: number }[] }[];
  catalogues: IndexFile['catalogues'];
  warnings: string[];
};

export type DealsOffers = {
  generatedOn: string;
  files: { shop: string; group: string; items: number; markdown: string }[];
  warnings: string[];
};

async function readIndex(dir: string): Promise<IndexFile> {
  let raw: string;
  try {
    raw = await readFile(join(dir, 'index.json'), 'utf8');
  } catch {
    throw new UserInputError('Deals data is not available on this server yet (no export found).');
  }
  const index = JSON.parse(raw) as IndexFile;
  if (index.version !== DEALS_INDEX_VERSION) {
    throw new UserInputError(
      `Deals export has format version ${index.version}; this server reads ${DEALS_INDEX_VERSION}.`,
    );
  }
  return index;
}

/** Resolves an index entry inside `dir`; an absolute path or one climbing out of it is refused. */
function insideDir(dir: string, file: string): string {
  const full = resolve(dir, file);
  const rel = relative(resolve(dir), full);
  if (!rel || rel.startsWith('..') || resolve(rel) === rel) {
    throw new UserInputError(`Deals export lists an invalid file path: ${file}`);
  }
  return full;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function freshnessWarnings(index: IndexFile, today: string): string[] {
  const age = daysBetween(index.generatedOn, today);
  return age > DEALS_STALE_AFTER_DAYS
    ? [`The deals export is ${age} days old (from ${index.generatedOn}); some offers may have ended or changed.`]
    : [];
}

/** Matches a shop by id or display name, case-insensitively ("Local" → local-discounter). */
function findShop(index: IndexFile, wanted: string): IndexFile['shops'][number] | undefined {
  const w = wanted.trim().toLowerCase();
  return index.shops.find(s => s.id === w || s.name.toLowerCase() === w);
}

/**
 * Summary of the deals export: when it was made, the product groups, each shop's groups with item counts and the
 * catalogues still valid on `today` (YYYY-MM-DD), with links.
 */
export async function getDealsOverview(dir: string, today: string): Promise<DealsOverview> {
  const index = await readIndex(dir);
  return {
    generatedOn: index.generatedOn,
    groups: index.groups,
    shops: index.shops.map(s => ({
      id: s.id,
      name: s.name,
      groups: s.groups.map(g => ({ group: g.group, items: g.items })),
    })),
    catalogues: index.catalogues.filter(c => !c.validTo || c.validTo >= today),
    warnings: freshnessWarnings(index, today),
  };
}

/**
 * Markdown offer tables for the given product groups, one per shop that has offers in that group. `shops` (ids or
 * names) limits the result. Groups and shops come from the export's index.json; unknown ones are a user error listing
 * the known ones, and groups a chosen shop has no offers in become warnings.
 */
export async function getDealsOffers(
  dir: string,
  query: { groups: string[]; shops?: string[] },
  today: string,
): Promise<DealsOffers> {
  const index = await readIndex(dir);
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
    const unknown = query.shops.filter(s => !findShop(index, s));
    if (unknown.length) {
      throw new UserInputError(
        `Unknown shop: ${unknown.join(', ')}. Known shops: ${index.shops.map(s => `${s.name} (${s.id})`).join(', ')}.`,
      );
    }
    shops = query.shops.map(s => findShop(index, s)!);
  }

  const files: DealsOffers['files'] = [];
  for (const shop of shops) {
    for (const group of groups) {
      const entry = shop.groups.find(g => g.group === group);
      if (!entry) {
        if (query.shops?.length) warnings.push(`${shop.name} has no current offers in ${group}.`);
        continue;
      }
      files.push({
        shop: shop.name,
        group,
        items: entry.items,
        markdown: await readFile(insideDir(dir, entry.file), 'utf8'),
      });
    }
  }
  return { generatedOn: index.generatedOn, files, warnings };
}
