import { getWeekDayTargets } from '@my-hub/shared/services';
import { logger } from '@my-hub/shared/utils';

/**
 * A menu week's ranges, or null (logged) when they can't be read. The menu routes send them next to
 * a menu that is already loaded or saved, so a failed read must not turn that answer into a 500:
 * the page then shows the menu without its targets.
 */
export async function readMenuWeekTargets(userId: string, weekStart: string) {
  try {
    return await getWeekDayTargets(userId, weekStart);
  } catch (error) {
    logger.error('Failed to read the day targets of a menu week', {
      userId,
      weekStart,
      error: error instanceof Error ? error.message : error,
    });
    return null;
  }
}
