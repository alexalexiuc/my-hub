import { Cron } from 'croner';
import { logger } from '@my-hub/shared/utils';
import { syncDueFlights } from './flight-sync.js';
import { backupDbToS3 } from './db-backup.js';
import { backupNotesToS3 } from './notes-backup.js';
import { backupDockerLogsToS3 } from './docker-log-backup.js';
import { cleanupOldDbLogs } from './db-log-cleanup.js';
import { sendCaloriesWeeklyReports } from './calories-weekly-report.js';
import { sendCaloriesMonthlyReports } from './calories-monthly-report.js';
import { recalculateFinanceBalances } from './finances-balance-recalc.js';
import { syncTickerPrices } from './ticker-price-sync.js';
import { snapshotFinanceNetWorth } from './finance-networth-snapshot.js';
import { sendFinanceMonthlyReports } from './finance-monthly-report.js';
import { sendFinanceYearlyReports } from './finance-yearly-report.js';
import { sendFinanceDepositAlerts } from './finance-deposit-alerts.js';
import { addDueReceiptPayments } from '@my-hub/shared/services';
import { sendDealsListAlerts } from './deals-list-alerts.js';
import { deactivateInactiveUsers } from './inactive-user-deactivation.js';

interface Task {
  name: string;
  cron: string;
  fn: () => Promise<void>;
}

export const tasks: Task[] = [
  {
    name: 'flight-sync',
    cron: '*/5 * * * *', // every 5th minute
    fn: syncDueFlights,
  },
  {
    name: 'db-backup',
    cron: '0 0 1 * * *', // every day at 1:00 AM
    fn: backupDbToS3,
  },
  {
    name: 'notes-backup',
    cron: '0 0 2 * * *', // every day at 2:00 AM
    fn: backupNotesToS3,
  },
  {
    name: 'docker-log-backup',
    cron: '0 0 3 * * *', // every day at 3:00 AM
    fn: backupDockerLogsToS3,
  },
  {
    name: 'db-log-cleanup',
    cron: '0 0 1 1 * *', // 1st of every month at 1:00
    fn: cleanupOldDbLogs,
  },
  {
    name: 'calories-weekly-report',
    cron: '0 8 * * 1', // every Monday at 08:00
    fn: sendCaloriesWeeklyReports,
  },
  {
    name: 'calories-monthly-report',
    cron: '0 8 1 * *', // 1st of every month at 08:00
    fn: sendCaloriesMonthlyReports,
  },
  {
    name: 'finances-balance-recalc',
    cron: '0 3 * * *', // every day at 03:00
    fn: recalculateFinanceBalances,
  },
  {
    // Xetra closes 17:30 CET (15:30–16:30 UTC depending on DST); 18:00 UTC is
    // safely after close year-round. Daily incl. weekends is fine — only missing
    // ranges are fetched, so non-trading days are cheap no-ops.
    name: 'ticker-price-sync',
    cron: '0 18 * * *', // every day at 18:00 UTC
    fn: syncTickerPrices,
  },
  {
    // Runs before finance-monthly-report so the report's net worth trajectory (yearly) and
    // reconciliation checks see a freshly-snapshotted just-completed month.
    name: 'finance-networth-snapshot',
    cron: '0 7 1 * *', // 1st of every month at 07:00
    fn: snapshotFinanceNetWorth,
  },
  {
    name: 'finance-monthly-report',
    cron: '0 8 1 * *', // 1st of every month at 08:00
    fn: sendFinanceMonthlyReports,
  },
  {
    // Only emails when a rule fires (maturity in 14 days, payout overdue) — no routine digest.
    name: 'finance-deposit-alerts',
    cron: '0 6 * * *', // every day at 06:00 UTC
    fn: sendFinanceDepositAlerts,
  },
  {
    // Cheap poll: only reads the deals export when its index.json changed (the gatherer runs a few times a week),
    // then emails new offers for watched list items.
    name: 'deals-list-alerts',
    cron: '*/15 * * * *', // every 15 minutes
    fn: sendDealsListAlerts,
  },
  {
    // A receipt scanned in the Hub whose card payment the bank has not reported within an hour becomes a payment.
    name: 'receipt-payments',
    cron: '*/10 * * * *', // every 10 minutes
    fn: addDueReceiptPayments,
  },
  {
    // No Hub/MCP request for 3 months → account off (data kept) + one email saying where to write to get it back.
    name: 'inactive-user-deactivation',
    cron: '0 9 * * *', // every day at 09:00 UTC
    fn: deactivateInactiveUsers,
  },
  {
    // Jan 5th, not Jan 1st — gives a buffer for late-posting December transactions and
    // month-end reconciliation before the yearly report is generated.
    name: 'finance-yearly-report',
    cron: '0 8 5 1 *', // January 5th at 08:00
    fn: sendFinanceYearlyReports,
  },
];

export function startPollLoop(): void {
  logger.info('[worker] Scheduling tasks:');

  for (const task of tasks) {
    new Cron(task.cron, { protect: true, timezone: 'UTC' }, async () => {
      try {
        await task.fn();
      } catch (err) {
        logger.error(`[worker] Error in task ${task.name}:`, err);
      }
    });

    logger.info(`[worker]   ${task.name} → ${task.cron}`);
  }
}
