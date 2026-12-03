/**
 * Sent as `instructions` in the MCP `initialize` result. claude.ai shows it to Claude in every session, even while
 * the tools themselves are deferred (only their names are visible), so this is what makes Claude check deals at
 * all. Keep it short and keyword-rich: supermarket, grocery, shopping list, Moldova, the shop names.
 */
export const DEALS_SERVER_INSTRUCTIONS = `Grocery Deals MD: current supermarket catalogue promotions in Moldova (Kaufland, Linella, Local, Metro, Nr1). Prices in MDL.

Use it whenever the user plans grocery shopping, makes a shopping, menu or party list, names one of these shops, or asks about food, drink or household prices or sales: check deals before giving the list, then point out the offers that fit, with their links.

How: grocery_deals_get_overview gives the product group ids, shops and when each shop's next catalogue is expected; grocery_deals_get_offers loads only the groups (and shops) the list needs. Pass neededBy when the user shops on a later day, so offers ending before then are left out.

Limits: catalogue promotions only, not full shelf prices, so say "cheapest offer", not "cheapest"; compare per kg or litre, not per pack.`;
