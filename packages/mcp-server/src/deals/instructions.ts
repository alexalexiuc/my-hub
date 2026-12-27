import type { DealsMarket } from '@my-hub/shared/services';
import { describeDealsMarket } from './market';

/**
 * Sent as `instructions` in the MCP `initialize` result. claude.ai shows it to Claude in every session, even while
 * the tools themselves are deferred (only their names are visible), so this is what makes Claude use the lists and
 * check deals at all. Keep it short and keyword-rich: shopping list, supermarket, grocery, and the
 * shop names and region, which come from the deals export.
 */
export const dealsServerInstructions = (market: DealsMarket): string => {
  const covers = describeDealsMarket(market);
  return `Shopping & Deals MD: the user's shopping and chores lists (personal or shared with family), plus current supermarket catalogue promotions, and the discounts the user gets from their bank cards and memberships.${covers ? ` ${covers}` : ''}

Lists: whenever the user says they need, are out of, or should buy or do something ("we're out of milk", "add beer", "remind me to fix the tap"), add it with shopping_list_add. Choose the list from each list's description (shopping_list_get); if nothing clearly fits, leave list out so it goes to the user's default list, and say which list it went to. Give grocery items a productGroup so the checklist follows the shop layout. When the user says they bought something, or you learn of a purchase (receipt, finances transaction), check it off with shopping_list_update_items. In a shop, shopping_list_get is the checklist. Items with a source "weekly-menu:…" are a Calories weekly menu's groceries: re-planning the menu replaces the unbought ones. Deal alerts: give items worth waiting for a promotion dealTerms (words as the catalogues print them, in their language); the user is emailed when a new catalogue has them on offer. Use action watch / unwatch when the user asks to watch or stop watching an item.

Deals: whenever the user plans grocery shopping, makes a shopping, menu or party list, names one of these shops, or asks about food, drink or household prices or sales, check deals before giving the list, then point out the offers that fit, with their links. grocery_deals_get_overview gives the product group ids, shops and when each shop's next catalogue is expected; grocery_deals_get_offers loads only the groups (and shops) the list needs. Pass neededBy when the user shops on a later day, so offers ending before then are left out.

Perks: discounts from programs the user belongs to (bank cards, clubs, employers). When the user plans to eat out, buy something, book a service or visit a place, call perks_get_discounts (with a query for the place or category) and mention a discount only if one of their programs gives it, with its conditions and link. Each user follows their own programs with perks_manage_programs; never assume someone holds a card. A user who follows none sees nothing; offer to set it up only when it is relevant.

Limits: catalogue promotions only, not full shelf prices, so say "cheapest offer", not "cheapest"; compare per kg or litre, not per pack.`;
};
