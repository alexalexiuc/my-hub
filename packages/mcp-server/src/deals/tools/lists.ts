import { z } from 'zod';
import {
  SHOP_LIST_DEAL_TERM_MAX_LENGTH,
  SHOP_LIST_ITEM_LOCATION_MAX_LENGTH,
  SHOP_LIST_ITEM_SHOP_MAX_LENGTH,
  SHOP_LIST_ITEM_URL_MAX_LENGTH,
  SHOP_LIST_MAX_DEAL_TERMS,
  SHOP_LIST_MAX_ITEMS_PER_CALL,
  ShopListKindValues,
} from '@my-hub/shared/constants';
import {
  addShopListItems,
  clearCheckedShopListItems,
  createShopList,
  deleteShopList,
  getDealsOverview,
  getShopListItems,
  getShopListsOverview,
  leaveShopList,
  setDefaultShopList,
  shareShopList,
  ShopListError,
  unshareShopList,
  updateShopList,
  updateShopListItems,
} from '@my-hub/shared/services';
import { currentDateString } from '@my-hub/shared/utils';
import { envConfig } from '../../config/env';
import { toolResponse } from '../../shared/toolsUtils';
import type { ToolHandler } from '../../shared/types';

const listRef = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('List name (case-insensitive) or "#id". Omit for the user\'s default list.');

/** Shop-aisle order: the deals export's group order when it is available, else alphabetical. */
async function groupOrder(timezone: string | null): Promise<string[]> {
  try {
    return (await getDealsOverview(envConfig.DEALS_DIR, currentDateString(timezone))).groups.map(g => g.id);
  } catch {
    return [];
  }
}

const dealTerms = z
  .array(z.string().trim().min(1).max(SHOP_LIST_DEAL_TERM_MAX_LENGTH))
  .max(SHOP_LIST_MAX_DEAL_TERMS)
  .describe(
    'Deal alerts: 1–4 words or short phrases as the catalogues print this product, in their language, e.g. in ' +
      'Romanian: sausage → ' +
      '["cârnați", "crenvurști", "salam"], dish soap → ["detergent vase"], Pampers size 4 → ["scutece pampers"] ' +
      '(specific enough that wipes or other products do not match). The user is emailed when a new catalogue ' +
      'has it on offer (once per catalogue, again only when cheaper). Give them for grocery and household items ' +
      'worth waiting for a promotion; [] stops alerts.',
  );

const metadata = z
  .object({
    shop: z
      .string()
      .trim()
      .max(SHOP_LIST_ITEM_SHOP_MAX_LENGTH)
      .nullish()
      .describe('Shop name, e.g. "Emag", "Kaufland Botanica".'),
    url: z
      .string()
      .trim()
      .max(SHOP_LIST_ITEM_URL_MAX_LENGTH)
      .url()
      .regex(/^https?:\/\//i, 'http(s) links only')
      .or(z.literal(''))
      .nullish()
      .describe('Product page, when it is bought online.'),
    location: z
      .string()
      .trim()
      .max(SHOP_LIST_ITEM_LOCATION_MAX_LENGTH)
      .nullish()
      .describe(
        'Where the shop is, as the user gives it: "47.0105, 28.8638", a Plus Code ("8GR4+2X Chișinău"), a ' +
          'maps.app.goo.gl / Apple Maps / Waze link, or an address. Keep it as given; do not convert.',
      ),
  })
  .describe(
    'Extra item details, when the user gives them (all optional): shop, url for an online product, location for a ' +
      'physical shop. Merged into what the item has; null or "" clears a field.',
  );

// ---- shopping_list_get ----------------------------------------------------------

export const GetListSchema = z.object({
  list: listRef.optional(),
  includeChecked: z.boolean().optional().describe('Also return checked (bought / done) items. Default false.'),
});

export const getListTool: ToolHandler<typeof GetListSchema.shape> = async (input, { userId, timezone }) => {
  const [lists, items, order] = await Promise.all([
    getShopListsOverview(userId),
    getShopListItems(userId, { list: input.list, includeChecked: input.includeChecked }),
    groupOrder(timezone),
  ]);
  const rank = (g: string | null) => (g === null ? Number.MAX_SAFE_INTEGER : order.indexOf(g) + 1 || order.length + 1);
  return toolResponse({
    lists: lists.map(l => ({
      id: l.id,
      name: l.name,
      description: l.description,
      kind: l.kind,
      isDefault: l.isDefault,
      owner: l.isOwner ? 'you' : l.owner.name || l.owner.email,
      sharedWith: l.sharedWith.map(p => p.name || p.email),
      openItems: l.openItems,
      checkedItems: l.checkedItems,
    })),
    items: items.map(l => ({
      list: l.name,
      // Grouped the way a shop is laid out: same product group together, in the deals export's group order.
      items: [...l.items].sort(
        (a, b) => Number(a.checked) - Number(b.checked) || rank(a.productGroup) - rank(b.productGroup),
      ),
    })),
    warnings: lists.length ? [] : ['The user has no lists yet; the first shopping_list_add creates "Groceries".'],
  });
};

// ---- shopping_list_add ----------------------------------------------------------

export const AddItemsSchema = z.object({
  list: listRef.optional(),
  items: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(200).describe('What to buy or do, e.g. "milk", "fix the bathroom tap".'),
        quantity: z.string().trim().max(50).optional().describe('E.g. "2 L", "3 pcs".'),
        note: z.string().trim().max(300).optional(),
        productGroup: z
          .string()
          .trim()
          .max(64)
          .optional()
          .describe('Deals product group id (from grocery_deals_get_overview), e.g. "dairy". Shopping lists only.'),
        dealTerms: dealTerms.optional(),
        metadata: metadata.optional(),
        list: listRef.optional().describe("This item's list, when items of one call go to different lists."),
      }),
    )
    .min(1)
    .max(SHOP_LIST_MAX_ITEMS_PER_CALL),
});

export const addItemsTool: ToolHandler<typeof AddItemsSchema.shape> = async (input, { userId }) => {
  const r = await addShopListItems(userId, input);
  const where = [...new Set([...r.added, ...r.updated].map(i => i.list))];
  return toolResponse({
    summary:
      `Added ${r.added.length}${r.updated.length ? `, updated ${r.updated.length} already on the list` : ''} → ` +
      `${where.join(', ')}. Tell the user which list it went to.`,
    ...r,
  });
};

// ---- shopping_list_update_items --------------------------------------------------

export const UpdateItemsSchema = z.object({
  itemIds: z.array(z.number().int().positive()).min(1).max(100).describe('Item ids from shopping_list_get.'),
  action: z
    .enum(['check', 'uncheck', 'remove', 'move', 'watch', 'unwatch', 'details'])
    .describe(
      'check = bought / done; remove = delete by mistake; move = to another list (toList); watch / unwatch = ' +
        'switch deal alerts on / off (watch needs dealTerms unless the item already has them); details = set ' +
        'its details (metadata).',
    ),
  toList: listRef.optional().describe('Target list for move.'),
  dealTerms: dealTerms.optional().describe("watch: the catalogue words to match (replaces the item's words)."),
  metadata: metadata.optional().describe('details: shop / url / location, merged into each item; null or "" clears.'),
});

export const updateItemsTool: ToolHandler<typeof UpdateItemsSchema.shape> = async (input, { userId }) =>
  toolResponse(await updateShopListItems(userId, input));

// ---- shopping_list_manage --------------------------------------------------------

export const ManageSchema = z.object({
  action: z
    .enum(['create', 'update', 'delete', 'setDefault', 'share', 'unshare', 'leave', 'clearChecked'])
    .describe(
      'create (name, description, kind, makeDefault); update / delete (owner); setDefault; share / unshare (owner, ' +
        'email of a my-hub user); leave (a list shared with you); clearChecked (delete checked items).',
    ),
  list: listRef.optional().describe('The list to act on (not for create).'),
  name: z.string().trim().min(1).max(100).optional().describe('create: the name; update: a new name.'),
  description: z
    .string()
    .trim()
    .max(500)
    .optional()
    .describe('What goes on this list, in plain words; used to choose the list for new items.'),
  kind: z.enum(ShopListKindValues).optional().describe('shopping (default) or tasks (chores, home jobs).'),
  makeDefault: z.boolean().optional().describe("create: make it the user's default list."),
  email: z.string().trim().email().max(200).optional().describe("share / unshare: the member's my-hub email."),
});

function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new ShopListError(`This action needs ${what}.`);
  return value;
}

export const manageTool: ToolHandler<typeof ManageSchema.shape> = async (input, { userId }) => {
  const { action } = input;
  if (action === 'create') {
    const list = await createShopList(userId, {
      name: need(input.name, 'name'),
      description: input.description,
      kind: input.kind ?? 'shopping',
      makeDefault: input.makeDefault,
    });
    return toolResponse({ created: { id: list.id, name: list.name }, lists: await getShopListsOverview(userId) });
  }
  if (action === 'clearChecked') return toolResponse(await clearCheckedShopListItems(userId, input.list));
  const list = need(input.list, 'list');
  switch (action) {
    case 'update': {
      const l = await updateShopList(userId, list, {
        name: input.name,
        description: input.description,
        kind: input.kind,
      });
      return toolResponse({ updated: { id: l.id, name: l.name, description: l.description, kind: l.kind } });
    }
    case 'delete':
      return toolResponse({ deleted: await deleteShopList(userId, list) });
    case 'setDefault':
      return toolResponse({ default: (await setDefaultShopList(userId, list)).name });
    case 'share': {
      const r = await shareShopList(userId, list, need(input.email, 'email'));
      return toolResponse({ shared: r.list.name, with: r.person.name || r.person.email });
    }
    case 'unshare': {
      const r = await unshareShopList(userId, list, need(input.email, 'email'));
      return toolResponse({ list: r.list.name, removed: r.removed });
    }
    case 'leave':
      return toolResponse({ left: (await leaveShopList(userId, list)).name });
  }
};
