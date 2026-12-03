import { z } from 'zod';
import { getDealsOffers, getDealsOverview } from '@my-hub/shared/services';
import { currentDateString } from '@my-hub/shared/utils';
import { envConfig } from '../../config/env';
import { yyyyMmDdSchema } from '../../shared/schemas';
import { toolResponse } from '../../shared/toolsUtils';
import type { ToolHandler } from '../../shared/types';

// ---- grocery_deals_get_overview ------------------------------------------------

export const GetOverviewSchema = z.object({});

export const getOverviewTool: ToolHandler<typeof GetOverviewSchema.shape> = async (_input, { timezone }) =>
  toolResponse(await getDealsOverview(envConfig.DEALS_DIR, currentDateString(timezone)));

// ---- grocery_deals_get_offers --------------------------------------------------

export const GetOffersSchema = z.object({
  groups: z
    .array(z.string().trim().min(1).max(64))
    .min(1)
    .max(30)
    .describe(
      'Product group ids from grocery_deals_get_overview, e.g. beer + sausage → ["alcohol", "meat-fish"]; laundry ' +
        'gel → ["household"]. Load every group the shopping list touches in one call. An unknown id returns the ' +
        'current list.',
    ),
  shops: z
    .array(z.string().trim().min(1).max(64))
    .max(20)
    .optional()
    .describe('Shop names or ids to limit to, e.g. ["Metro"] when the user is in that shop. Omit for all shops.'),
  neededBy: yyyyMmDdSchema
    .optional()
    .describe(
      'The day the user will shop (YYYY-MM-DD), when it is not today. Offers not valid on that day are left out, ' +
        'with a warning per shop and when its next catalogue is expected. Omit to get everything valid now.',
    ),
});

/** Markdown tables go back as text blocks (one per shop and group) — JSON-escaping them would only add tokens. */
export const getOffersTool: ToolHandler<typeof GetOffersSchema.shape> = async (input, { timezone }) => {
  const { generatedOn, neededBy, files, warnings } = await getDealsOffers(
    envConfig.DEALS_DIR,
    { groups: input.groups, shops: input.shops, neededBy: input.neededBy },
    currentDateString(timezone),
  );
  const head = [
    `Deals export from ${generatedOn}${neededBy ? `, offers valid on ${neededBy}` : ''}; ${files.length} file(s).`,
    ...warnings.map(w => `Warning: ${w}`),
  ];
  return {
    content: [
      { type: 'text' as const, text: head.join('\n') },
      ...files.map(f => ({ type: 'text' as const, text: f.markdown })),
    ],
  };
};
