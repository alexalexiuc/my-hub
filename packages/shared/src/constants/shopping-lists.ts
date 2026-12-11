/**
 * Shopping lists: long-lived lists (groceries, home, personal…) that a user owns and can share with other my-hub
 * users. Served by the deals MCP server ("Shopping & Deals MD") next to the supermarket offers.
 */

/** What a list is for. Only shopping lists use product groups and deal lookups. */
export const ShopListKinds = {
  Shopping: 'shopping',
  /** Chores, home jobs: plain to-dos. */
  Tasks: 'tasks',
} as const;
export type ShopListKind = (typeof ShopListKinds)[keyof typeof ShopListKinds];
export const ShopListKindValues = Object.values(ShopListKinds) as [ShopListKind, ...ShopListKind[]];

/** Name of the list created on a user's first add when they have none. */
export const SHOP_LIST_FIRST_NAME = 'Groceries';
export const SHOP_LIST_FIRST_DESCRIPTION = 'Food, drinks and household consumables from supermarkets.';

/**
 * Extra details on an item, kept in its `metadata` JSONB. All optional; today where to get it: an online product has a
 * `url`, a shop on the map a `location`. Add new keys here (and to ShopListItemMetadataKeys); old rows simply lack them.
 */
export type ShopListItemMetadata = {
  /** Shop name, e.g. "Kaufland Botanica", "Emag". */
  shop?: string;
  /** Product page, http(s). */
  url?: string;
  /**
   * Where the shop is, as any map tool gives it: "47.0105, 28.8638", a "geo:" URI, a Plus Code ("8GR4+2X Chișinău"),
   * a short map link (maps.app.goo.gl, Apple Maps, Waze, OSM) or an address.
   */
  location?: string;
};
export const ShopListItemMetadataKeys = [
  'shop',
  'url',
  'location',
] as const satisfies readonly (keyof ShopListItemMetadata)[];
export const SHOP_LIST_ITEM_SHOP_MAX_LENGTH = 100;
export const SHOP_LIST_ITEM_URL_MAX_LENGTH = 2000;
export const SHOP_LIST_ITEM_LOCATION_MAX_LENGTH = 300;

/** Limits that keep one call small. */
export const SHOP_LIST_MAX_ITEMS_PER_CALL = 50;
export const SHOP_LIST_MAX_LISTS_PER_USER = 30;

/**
 * Deal watching: catalogue words (Romanian, as the catalogues print them) saved on a shopping item, matched against
 * new offers in the item's product group. At most this many words per item, each at most this long.
 */
export const SHOP_LIST_MAX_DEAL_TERMS = 6;
export const SHOP_LIST_DEAL_TERM_MAX_LENGTH = 60;
/** Offers listed per item in one alert email; the rest are counted. */
export const DEAL_ALERT_OFFERS_PER_ITEM = 3;
