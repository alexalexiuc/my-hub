import { route } from '@/lib/api/route';
import { fetchWeeklyReportCaloriesData, buildWeeklyReportHtml } from '@my-hub/shared/services';
import { getLastMonday, utcMidnight } from '@my-hub/shared/utils';
import { WeeklyPreviewQuerySchema } from '../reports.schemas';

/**
 * GET /api/calories/reports/weekly-preview?weekStart=YYYY-MM-DD
 * Returns the rendered weekly report HTML for the authenticated user. Without `weekStart` it
 * renders the last finished week, the one the weekly email covers.
 */
export const GET = route({ query: WeeklyPreviewQuerySchema })(async ({ user, query }) => {
  const weekStart = query.weekStart ? utcMidnight(query.weekStart) : getLastMonday();

  const data = await fetchWeeklyReportCaloriesData(user.id, weekStart);
  if (!data) {
    return { skipped: 'no_data' };
  }

  return { html: buildWeeklyReportHtml(data) };
});
