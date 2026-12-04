/**
 * Sent as `instructions` in the MCP `initialize` result. claude.ai shows it to Claude in every session, even while
 * the tools themselves are deferred (only their names are visible), so this is what makes Claude use the lists and
 * check deals at all. Keep it short and keyword-rich: shopping list, supermarket, grocery, Moldova, the shop names.
 */
export const DEALS_SERVER_INSTRUCTIONS = `Shopping & Deals MD: the user's shopping and chores lists (personal or shared with family), plus current supermarket catalogue promotions in Moldova (Kaufland, Linella, Local, Metro, Nr1, Bonus, Alcomarket, Zolușca, Casa Curată). Prices in MDL.

Lists: whenever the user says they need, are out of, or should buy or do something ("we're out of milk", "add beer", "remind me to fix the tap"), add it with shopping_list_add. Choose the list from each list's description (shopping_list_get); if nothing clearly fits, leave list out so it goes to the user's default list, and say which list it went to. Give grocery items a productGroup so the checklist follows the shop layout. When the user says they bought something, or you learn of a purchase (receipt, finances transaction), check it off with shopping_list_update_items. In a shop, shopping_list_get is the checklist. Items with a source "weekly-menu:…" are a Calories weekly menu's groceries: re-planning the menu replaces the unbought ones. Deal alerts: give items worth waiting for a promotion dealTerms (Romanian catalogue words); the user is emailed when a new catalogue has them on offer. Use action watch / unwatch when the user asks to watch or stop watching an item.

Deals: whenever the user plans grocery shopping, makes a shopping, menu or party list, names one of these shops, or asks about food, drink or household prices or sales, check deals before giving the list, then point out the offers that fit, with their links. grocery_deals_get_overview gives the product group ids, shops and when each shop's next catalogue is expected; grocery_deals_get_offers loads only the groups (and shops) the list needs. Pass neededBy when the user shops on a later day, so offers ending before then are left out.

Limits: catalogue promotions only, not full shelf prices, so say "cheapest offer", not "cheapest"; compare per kg or litre, not per pack.`;
