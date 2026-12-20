import { route, routeHttpError } from '@/lib/api/route';
import {
  getPortfolio,
  getPositionPriceHistory,
  getUserActiveBudget,
  type PositionPriceSeries,
} from '@my-hub/shared/services';

export type PositionPriceHistoryResponse = { series: PositionPriceSeries[] };

export const GET = route(async ({ user }) => {
  const budget = await getUserActiveBudget(user.id);
  if (!budget) routeHttpError(404, { error: 'No budget found' });
  const portfolio = await getPortfolio(user.id, budget.id);
  if (!portfolio) routeHttpError(404, { error: 'Portfolio not found' });

  const response: PositionPriceHistoryResponse = {
    series: await getPositionPriceHistory(user.id, budget.id, portfolio.id),
  };
  return response;
});
