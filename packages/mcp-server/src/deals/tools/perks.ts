import { z } from 'zod';
import { getPerkDiscounts, getPerkPrograms, setPerkPrograms } from '@my-hub/shared/services';
import { currentDateString } from '@my-hub/shared/utils';
import { envConfig } from '../../config/env';
import { toolResponse } from '../../shared/toolsUtils';
import type { ToolHandler } from '../../shared/types';

const programList = z.array(z.string().trim().min(1).max(100)).max(20);

// ---- perks_manage_programs -----------------------------------------------------

export const ManageProgramsSchema = z.object({
  follow: programList
    .optional()
    .describe(
      'Program ids or names the user belongs to and wants discounts for, e.g. ["micb-world-elite"]. Only ones ' +
        'the user said they have.',
    ),
  unfollow: programList.optional().describe('Program ids or names the user no longer wants to see.'),
});

export const manageProgramsTool: ToolHandler<typeof ManageProgramsSchema.shape> = async (
  input,
  { userId, timezone },
) => {
  const today = currentDateString(timezone);
  const dir = envConfig.DEALS_DIR;
  return toolResponse(
    input.follow?.length || input.unfollow?.length
      ? await setPerkPrograms(dir, userId, { follow: input.follow, unfollow: input.unfollow }, today)
      : await getPerkPrograms(dir, userId, today),
  );
};

// ---- perks_get_discounts -------------------------------------------------------

export const GetDiscountsSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe(
      'Words to look for in the partner name, category, description, address or website, e.g. "sushi", ' +
        '"dental", "flowers", "Botanica". Omit for every discount of the followed programs.',
    ),
  kind: z
    .enum(['partner', 'campaign'])
    .optional()
    .describe('partner = standing discount at a place; campaign = time-limited offer (cashback days etc.).'),
});

export const getDiscountsTool: ToolHandler<typeof GetDiscountsSchema.shape> = async (input, { userId, timezone }) =>
  toolResponse(
    await getPerkDiscounts(
      envConfig.DEALS_DIR,
      userId,
      { query: input.query, kind: input.kind },
      currentDateString(timezone),
    ),
  );
