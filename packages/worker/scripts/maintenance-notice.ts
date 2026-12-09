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
import {
  buildMaintenanceNoticeEmail,
  findUserById,
  generateUnsubscribeToken,
  getSubscribedUserIds,
  sendEmail,
  type MaintenancePhase,
} from '@my-hub/shared/services';
import { logger } from '@my-hub/shared/utils';
import { workerEnvConfig } from '../src/config/env.js';

const KEY = 'platform_maintenance';
const USAGE =
  'Usage: maintenance-notice down --start <ISO time with offset, e.g. 2026-12-09T12:00+02:00> --minutes <n> [--note "..."]\n' +
  '       maintenance-notice up [--note "..."]\n' +
  'Options: --dry-run (send nothing) · --only <email> (send to that user only)';

function parseArgs(argv: string[]) {
  const [phase, ...rest] = argv;
  const opts: Record<string, string | true> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) opts[a.slice(2)] = true;
    else opts[a.slice(2)] = (i++, next);
  }
  if (phase !== 'down' && phase !== 'up') throw new Error(USAGE);
  const str = (k: string) => (typeof opts[k] === 'string' ? (opts[k] as string) : undefined);
  let start: Date | undefined;
  let minutes: number | undefined;
  if (phase === 'down') {
    const s = str('start');
    if (!s || !/([+-]\d{2}:?\d{2}|Z)$/.test(s)) throw new Error(`--start needs a time with its UTC offset.\n${USAGE}`);
    start = new Date(s);
    minutes = Number(str('minutes'));
    if (Number.isNaN(start.getTime()) || !Number.isInteger(minutes) || minutes <= 0) throw new Error(USAGE);
  }
  return {
    phase: phase as MaintenancePhase,
    start,
    minutes,
    note: str('note'),
    only: str('only')?.toLowerCase(),
    dryRun: opts['dry-run'] === true,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const hubUrl = workerEnvConfig.HUB_URL;
  const users = (await Promise.all((await getSubscribedUserIds(KEY)).map(id => findUserById(id)))).filter(
    u => u && (!args.only || u.email.toLowerCase() === args.only),
  );
  if (args.only && !users.length) throw new Error(`No subscribed, active, verified user with email ${args.only}.`);
  logger.info(`[maintenance-notice] ${args.phase}: ${users.length} recipient(s)${args.dryRun ? ' (dry run)' : ''}`);

  let sent = 0;
  for (const user of users) {
    if (!user) continue;
    const token = await generateUnsubscribeToken(user.id, KEY);
    const mail = buildMaintenanceNoticeEmail({
      phase: args.phase,
      start: args.start,
      minutes: args.minutes,
      note: args.note,
      timezone: user.timezone,
      hubUrl,
      unsubscribeUrl: `${hubUrl}/api/unsubscribe?token=${token}`,
    });
    if (args.dryRun) {
      logger.info(`  would send to user ${user.id} (tz ${user.timezone ?? 'UTC'}): ${mail.subject}`);
      continue;
    }
    try {
      await sendEmail({ to: user.email, subject: mail.subject, html: mail.html, text: mail.text });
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
