/**
 * Supermarket deals constants. The data is produced outside my-hub by a private gatherer that writes
 * `index.json` plus one Markdown file per shop and product group into a folder mounted read-only into the
 * mcp-server (`DEALS_DIR`).
 */

/** Where the mcp-server reads the deals export from when `DEALS_DIR` is not set. */
export const DEALS_DIR_DEFAULT = '/data/deals';

/** `index.json` format version this code understands. */
export const DEALS_INDEX_VERSION = 1;

/** Days after which the export counts as stale (the gatherer runs Mon/Thu/Sat). */
export const DEALS_STALE_AFTER_DAYS = 4;

/** Product groups the gatherer sorts offers into (one Markdown file per shop and group). */
export const DealGroups = {
  MeatFish: 'meat-fish',
  Dairy: 'dairy',
  FruitVeg: 'fruit-veg',
  Bakery: 'bakery',
  Pantry: 'pantry',
  Frozen: 'frozen',
  Sweets: 'sweets',
  CoffeeTea: 'coffee-tea',
  Drinks: 'drinks',
  Alcohol: 'alcohol',
  Baby: 'baby',
  Pets: 'pets',
  Household: 'household',
  PersonalCare: 'personal-care',
  HomeOther: 'home-other',
} as const;
export type DealGroup = (typeof DealGroups)[keyof typeof DealGroups];
export const DealGroupValues = Object.values(DealGroups) as [DealGroup, ...DealGroup[]];
