import { McpServer } from '@modelcontextprotocol/server';
import { defineTool, registerTools } from '../../shared/toolsUtils';
import { GetOffersSchema, getOffersTool, GetOverviewSchema, getOverviewTool } from './offers';

const dealsTools = [
  defineTool({
    name: 'deals_get_overview',
    description:
      'What the supermarket deals data covers: when it was gathered, the product groups, which shops (Kaufland, ' +
      'Linella, Local, Metro, Nr1 in Moldova) have offers in which group, and the catalogues valid today with links. ' +
      'Call it first to learn the product group ids and shop names for deals_get_offers, or when the user asks what ' +
      'is on sale or which catalogues are out. Relay `warnings` (e.g. stale data).',
    inputSchema: GetOverviewSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getOverviewTool,
  }),
  defineTool({
    name: 'deals_get_offers',
    description:
      'Current discount offers for a shopping list, as Markdown tables per shop and product group. Group ids are ' +
      'defined by the data, so call deals_get_overview first if you do not have them yet. Map the list to groups yourself ("I am in Metro, need beer and sausage" → groups ["alcohol", "meat-fish"], shops ["Metro"]). ' +
      'Product names are Romanian as printed: match by meaning (sausage = salam, cârnați, crenvurști, parizer, ' +
      'safalade). Columns: Type, Product (link to the catalogue page, or the product photo for Kaufland), Price, ' +
      'Was, −%, Per kg/L (* = computed from the pack size), Card (loyalty card needed). Each section shows the ' +
      'catalogue and its validity. Compare per kg/L, not per pack; always give the link so the user can check. These ' +
      'are catalogue promotions only, not full shelf prices, so say "cheapest offer", not "cheapest".',
    inputSchema: GetOffersSchema.shape,
    annotations: { readOnlyHint: true },
    callback: getOffersTool,
  }),
];

export function registerDealsTools(server: McpServer) {
  registerTools(server, dealsTools);
}
