import { route } from '@/lib/api/route';
import { fetchMonthlyReportCaloriesData, buildMonthlyReportHtml } from '@my-hub/shared/services';
import { getLastMonthStart, utcMidnight } from '@my-hub/shared/utils';
import { MonthlyPreviewQuerySchema } from '../reports.schemas';

/**
 * GET /api/calories/reports/monthly-preview?monthStart=YYYY-MM-DD
 * Returns the rendered monthly report HTML for the authenticated user. Without `monthStart` it
 * renders the last finished month, the one the monthly email covers.
 */
export const GET = route({ query: MonthlyPreviewQuerySchema })(async ({ user, query }) => {
  const monthStart = query.monthStart ? utcMidnight(query.monthStart) : getLastMonthStart();

  const data = await fetchMonthlyReportCaloriesData(user.id, monthStart);
  if (!data) {
    return { skipped: 'no_data' };
  }

  return { html: buildMonthlyReportHtml(data) };
});
