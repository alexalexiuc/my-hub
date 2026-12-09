/**
 * Emails every active, verified user a planned-maintenance notice (`down`) or an all-clear (`up`), with times in each
 * user's own timezone and in UTC. Users can opt out (subscription `platform_maintenance`).
 *
 *   node dist/maintenance-notice.js down --start 2026-12-09T12:00+02:00 --minutes 30 [--note "BIOS update"]
 *   node dist/maintenance-notice.js up [--note "..."]
 *   options: --dry-run (list recipients, send nothing) · --only <email> (send to that one user, to test)
 *
 * In production: `docker compose -p my-hub exec worker node dist/maintenance-notice.js …`.
 */
import 'dotenv-mono/load';
import { parseArgs } from 'node:util';
import {
  buildMaintenanceNoticeEmail,
  generateUnsubscribeToken,
  getSubscribedUsers,
  sendEmail,
  type MaintenanceNoticeData,
} from '@my-hub/shared/services';
import { logger } from '@my-hub/shared/utils';
import { workerEnvConfig } from '../src/config/env.js';

const KEY = 'platform_maintenance';
const USAGE =
  'Usage: maintenance-notice down --start <ISO time with offset, e.g. 2026-12-09T12:00+02:00> --minutes <n> [--note "..."]\n' +
  '       maintenance-notice up [--note "..."]\n' +
  'Options: --dry-run (send nothing) · --only <email> (send to that user only)';

/** The notice (without per-user fields) and the run options, from the command line. */
function readArgs(argv: string[]) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      start: { type: 'string' },
      minutes: { type: 'string' },
      note: { type: 'string' },
      only: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const [phase] = positionals;
  const run = { only: values.only?.toLowerCase(), dryRun: values['dry-run'] };
  if (phase === 'up') return { notice: { phase, note: values.note } as const, ...run };
  if (phase !== 'down') throw new Error(USAGE);
  if (!values.start || !/([+-]\d{2}:?\d{2}|Z)$/.test(values.start)) {
    throw new Error(`--start needs a time with its UTC offset.\n${USAGE}`);
  }
  const start = new Date(values.start);
  const minutes = Number(values.minutes);
  if (Number.isNaN(start.getTime()) || !Number.isInteger(minutes) || minutes <= 0) throw new Error(USAGE);
  return { notice: { phase, start, minutes, note: values.note } as const, ...run };
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  const hubUrl = workerEnvConfig.HUB_URL;
  const users = (await getSubscribedUsers(KEY)).filter(u => !args.only || u.email.toLowerCase() === args.only);
  if (args.only && !users.length) throw new Error(`No subscribed, active, verified user with email ${args.only}.`);
  logger.info(
    `[maintenance-notice] ${args.notice.phase}: ${users.length} recipient(s)${args.dryRun ? ' (dry run)' : ''}`,
  );

  let sent = 0;
  for (const user of users) {
    const notice: MaintenanceNoticeData = { ...args.notice, timezone: user.timezone, hubUrl };
    if (args.dryRun) {
      const { subject } = buildMaintenanceNoticeEmail(notice);
      logger.info(`  would send to user ${user.id} (tz ${user.timezone ?? 'UTC'}): ${subject}`);
      continue;
    }
    try {
      const token = await generateUnsubscribeToken(user.id, KEY);
      const mail = buildMaintenanceNoticeEmail({
        ...notice,
        unsubscribeUrl: `${hubUrl}/api/unsubscribe?token=${token}`,
      });
      await sendEmail({ to: user.email, ...mail });
      sent++;
    } catch (err) {
      logger.error(`[maintenance-notice] failed for user ${user.id}:`, err);
    }
  }
  logger.info(`[maintenance-notice] done — sent ${sent}/${users.length}`);
}

main()
  .then(() => process.exit(0))
  .catch(err => {
    logger.error(`[maintenance-notice] ${(err as Error).message}`);
    process.exit(1);
  });
