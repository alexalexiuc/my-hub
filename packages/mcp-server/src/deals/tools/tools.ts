import { McpServer } from '@modelcontextprotocol/server';
import { defineTool, registerTools } from '../../shared/toolsUtils';
import { GetOffersSchema, getOffersTool, GetOverviewSchema, getOverviewTool } from './offers';

// Descriptions open with the words a keyword tool search matches: supermarket, grocery, shopping list, Moldova and
// the shop names. Clients that defer tools only see names + descriptions until they search.
const KEYWORDS = 'Supermarket grocery deals for a shopping list in Moldova (Kaufland, Linella, Local, Metro, Nr1).';

const OVERVIEW_DESCRIPTION =
  `${KEYWORDS} Overview: when the data was gathered, the product group ids, which shops have offers in which group, ` +
  'the catalogues valid today with links, and per shop when its next catalogue is expected (an estimate), so you ' +
  'can say "wait until X". Call it first to learn the group ids for grocery_deals_get_offers. Relay `warnings`.';

const OFFERS_DESCRIPTION =
  `${KEYWORDS} Current catalogue promotions as Markdown tables per shop and product group. Map the list to group ids ` +
  '(from grocery_deals_get_overview) yourself: "I am in Metro, need beer and sausage" → groups ["alcohol", ' +
  '"meat-fish"], shops ["Metro"]. Pass neededBy when the user shops on a later day. Product names are Romanian as ' +
  'printed: match by meaning (sausage = salam, cârnați, crenvurști, parizer, safalade). Columns: Type, Product (link ' +
  'to the catalogue page, or the product photo for Kaufland), Price (MDL), Was, −%, Per kg/L (* = computed from the ' +
  'pack size), Card (loyalty card needed). Compare per kg/L, not per pack; always give the link. Promotions only, ' +
  'not full shelf prices: say "cheapest offer", not "cheapest". Relay the warnings.';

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
];

export function registerDealsTools(server: McpServer) {
  registerTools(server, dealsTools);
}
