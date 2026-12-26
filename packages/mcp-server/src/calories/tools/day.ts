import { setGymDayOverride } from '@my-hub/shared/services';
import { currentDateString } from '@my-hub/shared/utils';
import { z } from 'zod';
import type { ToolHandler } from '../../shared/types';
import { yyyyMmDdSchema } from '../../shared/schemas';
import { toolResponse } from '../../shared/toolsUtils';
import { buildDayRemaining } from '../models/remaining';

export const SetDaySchema = z.object({
  date: yyyyMmDdSchema.optional().describe('The date to set (YYYY-MM-DD). Defaults to today.'),
  isGymDay: z
    .boolean()
    .nullable()
    .describe(
      'true = the user trains that day, false = they do not, null = remove the exception and follow the weekly schedule',
    ),
});

export const setDayTool: ToolHandler<typeof SetDaySchema.shape> = async (input, { userId, timezone }) => {
  const date = input.date ?? currentDateString(timezone);
  await setGymDayOverride(userId, date, input.isGymDay);
  return toolResponse({ date, remaining: await buildDayRemaining(userId, date) });
};
