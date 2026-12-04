import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DEAL_ALERT_OFFERS_PER_ITEM, DEALS_TIMEZONE } from '@my-hub/shared/constants';
import {
  buildDealsListAlertsHtml,
  findDealAlerts,
  findUserById,
  generateUnsubscribeToken,
  getSubscribedUserIds,
  recordDealAlerts,
  sendEmail,
  type DealAlertItem,
} from '@my-hub/shared/services';
import { currentDateString, logger } from '@my-hub/shared/utils';
import { workerEnvConfig } from './config/env';

/** mtime of the export's index.json at the last completed run; null until the first run in this process. */
let lastExport: number | null = null;

/**
 * Emails list members about new offers for their watched items, once per gatherer run: it polls the export's
 * index.json and does the work only when it changed (and once after the worker starts, which is safe because sent
 * alerts are recorded and never sent twice). Sends nothing when nothing new matches.
 */
export async function sendDealsListAlerts(): Promise<void> {
  const dir = workerEnvConfig.DEALS_DIR;
  let mtime: number;
  try {
    mtime = (await stat(join(dir, 'index.json'))).mtimeMs;
  } catch {
    if (lastExport !== -1) logger.info(`[deals-list-alerts] No deals export at ${dir}; skipping`);
    lastExport = -1;
    return;
  }
  if (mtime === lastExport) return;

  const today = currentDateString(DEALS_TIMEZONE);
  const items = await findDealAlerts(dir, today);
  logger.info(`[deals-list-alerts] Export changed; ${items.length} watched item(s) with new offers`);
  if (items.length) await emailMembers(items, today);
  lastExport = mtime;
}

async function emailMembers(items: DealAlertItem[], today: string): Promise<void> {
  const subscribed = new Set(await getSubscribedUserIds('deals_list_alerts'));
  const recipients = [...new Set(items.flatMap(i => i.memberIds))].filter(id => subscribed.has(id));
  const failed = new Set<number>();
  let sent = 0;
  for (const userId of recipients) {
    const mine = items.filter(i => i.memberIds.includes(userId));
    try {
      const user = await findUserById(userId);
      if (!user) continue;
      const token = await generateUnsubscribeToken(userId, 'deals_list_alerts');
      const html = buildDealsListAlertsHtml(
        {
          items: mine,
          offersPerItem: DEAL_ALERT_OFFERS_PER_ITEM,
          urls: {
            unsubscribeUrl: `${workerEnvConfig.HUB_URL}/api/unsubscribe?token=${token}`,
            viewInAppUrl: `${workerEnvConfig.HUB_URL}/lists`,
          },
        },
        today,
      );
      const names = mine.map(i => i.text);
      const subject = `Deals: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}`;
      await sendEmail({ to: user.email, subject, html });
      sent++;
    } catch (err) {
      mine.forEach(i => failed.add(i.itemId));
      logger.error(`[deals-list-alerts] Failed for user ${userId}:`, err);
    }
  }
  // Record what went out (and what no subscribed member wanted), so it is not sent again. An item whose email failed
  // is retried with the next export.
  const recorded = await recordDealAlerts(items.filter(i => !failed.has(i.itemId)));
  logger.info(`[deals-list-alerts] Done — emails: ${sent}, sections recorded: ${recorded}`);
}
