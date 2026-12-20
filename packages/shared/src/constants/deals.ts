/**
 * Supermarket deals constants. The data is produced outside my-hub by a private gatherer that writes
 * `index.json` plus one Markdown file per shop and product group into a folder mounted read-only into the
 * mcp-server (`DEALS_DIR`).
 * Shops and product groups are defined by the gatherer and read from `index.json`; my-hub keeps no list of them.
 */

/** Where the mcp-server reads the deals export from when `DEALS_DIR` is not set. */
export const DEALS_DIR_DEFAULT = '/data/deals';

/** `index.json` format version this code understands. */
export const DEALS_INDEX_VERSION = 1;

/** Days after which the export counts as stale (the gatherer runs Mon/Thu/Sat). */
export const DEALS_STALE_AFTER_DAYS = 4;

/** The shops are in Moldova: catalogue dates are local days there. */
export const DEALS_TIMEZONE = 'Europe/Chisinau';

/**
 * `perks.json` format version this code understands. Perks are discounts a user gets by belonging to a program (a
 * bank card, a club, an employer…); the gatherer lists every program it collects and each user follows the ones
 * they belong to.
 */
export const DEALS_PERKS_VERSION = 1;

/** At most this many programs per user (the gatherer offers a handful; this only stops runaway input). */
export const DEALS_PERK_MAX_PROGRAMS = 50;

/** Kinds of perk offer: a standing discount at a place, or a time-limited campaign. */
export const PerkOfferKinds = {
  Partner: 'partner',
  Campaign: 'campaign',
} as const;
export type PerkOfferKind = (typeof PerkOfferKinds)[keyof typeof PerkOfferKinds];
