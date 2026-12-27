import { McpServer } from '@modelcontextprotocol/server';
import type { DealsMarket } from '@my-hub/shared/services';
import { defineTool, registerTools } from '../../shared/toolsUtils';
import { describeDealsMarket } from '../market';
import {
  AddItemsSchema,
  addItemsTool,
  GetListSchema,
  getListTool,
  ManageSchema,
  manageTool,
  UpdateItemsSchema,
  updateItemsTool,
} from './lists';
import { GetOffersSchema, getOffersTool, GetOverviewSchema, getOverviewTool } from './offers';
import { GetDiscountsSchema, getDiscountsTool, ManageProgramsSchema, manageProgramsTool } from './perks';

// Descriptions open with the words a keyword tool search matches: supermarket, grocery, shopping list.
// Clients that defer tools only see names + descriptions until they search. The shop names and region are matched
// too, but come from the deals export (`MARKET_TOOLS`): never write them here.
const KEYWORDS = 'Supermarket grocery deals for a shopping list.';

// Shopping-list tools: the words people use for a list (shopping list, groceries, to-buy, chores, todo).
const LIST_KEYWORDS = 'Shopping list, grocery list, to-buy / chores list (personal or shared with family).';

const LIST_GET_DESCRIPTION =
  `${LIST_KEYWORDS} The user's lists (name, description, default, members) and their open items, grouped by ` +
  'product type in shop-aisle order, ready to use as an in-store checklist. Item ids are for ' +
  'shopping_list_update_items. Pass list for one list; includeChecked to see bought items too.';

const LIST_ADD_DESCRIPTION =
  `${LIST_KEYWORDS} Add items. Pick the list from the user's words and each list's description ` +
  '(shopping_list_get); with no clear match omit list and the default list is used. Set productGroup (a deals ' +
  'group id like "dairy") on grocery items so the checklist follows the shop layout. Adding an item already open ' +
  'on the list updates it instead of duplicating. Put extra details the user gives in metadata (today: a ' +
  'shop, a product link, a map pin or coordinates). Say which list each item went to.';

const LIST_UPDATE_DESCRIPTION =
  `${LIST_KEYWORDS} Check off items the user bought or did (also when you learn of a purchase, e.g. from a ` +
  'receipt or a finances transaction), uncheck, remove, move them to another list, or set their details ' +
  '(metadata: shop, product url, map location). Ids from shopping_list_get.';

const LIST_MANAGE_DESCRIPTION =
  `${LIST_KEYWORDS} Create, rename / re-describe, delete lists; set the user's default list; share a list with ` +
  'another my-hub user by email, unshare, or leave a shared list; clear checked items. Only the owner changes or ' +
  'shares a list; every member edits its items. Confirm before delete.';

const OVERVIEW_DESCRIPTION =
  `${KEYWORDS} Overview: when the data was gathered, the product group ids, which shops have offers in which group, ` +
  'the catalogues valid today with links, and per shop when its next catalogue is expected (an estimate), so you ' +
  'can say "wait until X". Call it first to learn the group ids for grocery_deals_get_offers. Relay `warnings`.';

const OFFERS_DESCRIPTION =
  `${KEYWORDS} Current catalogue promotions as Markdown tables per shop and product group. Map the list to group ids ` +
  '(from grocery_deals_get_overview) yourself: "I am in Metro, need beer and sausage" → groups ["alcohol", ' +
  '"meat-fish"], shops ["Metro"]. Pass neededBy when the user shops on a later day. Product names are as ' +
  'printed, in the language of the catalogues: match by meaning (sausage also covers salami, frankfurters and ' +
  'similar). Columns: Type, Product (link to the catalogue page or the product photo), Price, Was, −%, Per kg/L ' +
  '(* = computed from the pack size), Card (loyalty card needed). Compare per kg/L, not per pack; always give the link. Promotions only, ' +
  'not full shelf prices: say "cheapest offer", not "cheapest". Relay the warnings.';

// Perk tools: discounts from belonging to a program (bank card, club, employer), not shop catalogues.
const PERK_KEYWORDS =
  'Card and membership discounts (perks): bank card discounts, cashback campaigns, club / loyalty / employer ' +
  'discounts at restaurants, shops, clinics and services.';

const PERK_PROGRAMS_DESCRIPTION =
  `${PERK_KEYWORDS} The discount programs available (e.g. each card type of a bank) and which ones the user ` +
  'follows; follow / unfollow them. Follow only programs the user says they belong to (they hold that card, are ' +
  'a member). Call with no arguments to list.';

const PERK_DISCOUNTS_DESCRIPTION =
  `${PERK_KEYWORDS} The discounts of the programs the user follows: partner discounts (% at a place, with ` +
  'conditions such as a minimum spend) and time-limited campaigns, best % first. Use when the user plans to eat ' +
  'out, buy something, book a service or visit a place, to say whether one of their cards or memberships gives a ' +
  'discount there. Pass query to search by place, category or area. A user who follows no program gets none: ' +
  'offer to set them up with perks_manage_programs only if relevant. Always give the link and the conditions.';

const dealsTools = [
  defineTool({
    name: 'grocery_deals_get_overview',
    description: OVERVIEW_DESCRIPTION,
    inputSchema: GetOverviewSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getOverviewTool,
  }),
  defineTool({
    name: 'grocery_deals_get_offers',
    description: OFFERS_DESCRIPTION,
    inputSchema: GetOffersSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getOffersTool,
  }),
  defineTool({
    name: 'shopping_list_get',
    description: LIST_GET_DESCRIPTION,
    inputSchema: GetListSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getListTool,
  }),
  defineTool({
    name: 'shopping_list_add',
    description: LIST_ADD_DESCRIPTION,
    inputSchema: AddItemsSchema.shape,
    callback: addItemsTool,
  }),
  defineTool({
    name: 'shopping_list_update_items',
    description: LIST_UPDATE_DESCRIPTION,
    inputSchema: UpdateItemsSchema.shape,
    callback: updateItemsTool,
  }),
  defineTool({
    name: 'shopping_list_manage',
    description: LIST_MANAGE_DESCRIPTION,
    inputSchema: ManageSchema.shape,
    annotations: { destructiveHint: true },
    callback: manageTool,
  }),
  defineTool({
    name: 'perks_get_discounts',
    description: PERK_DISCOUNTS_DESCRIPTION,
    inputSchema: GetDiscountsSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getDiscountsTool,
  }),
  defineTool({
    name: 'perks_manage_programs',
    description: PERK_PROGRAMS_DESCRIPTION,
    inputSchema: ManageProgramsSchema.shape,
    annotations: { idempotentHint: true, destructiveHint: false },
    callback: manageProgramsTool,
  }),
];

/** Tools that need to know the shops, the currency or the catalogue language. */
const MARKET_TOOLS = new Set([
  'grocery_deals_get_overview',
  'grocery_deals_get_offers',
  'shopping_list_add',
  'shopping_list_update_items',
]);

/** Registers the tools; what the deals export covers (`market`) is added to the descriptions that need it. */
export function registerDealsTools(server: McpServer, market?: DealsMarket) {
  const covers = market ? describeDealsMarket(market) : '';
  const describe = (tool: (typeof dealsTools)[number]) =>
    covers && MARKET_TOOLS.has(tool.name) ? { ...tool, description: `${tool.description} ${covers}` } : tool;
  registerTools(server, dealsTools.map(describe));
}
