/**
 * Admin command for the inactivity job (accounts with no Hub/MCP request for 3 months are deactivated daily).
 *
 *   node dist/inactive-users.js list              # who the job would deactivate now (nothing changes)
 *   node dist/inactive-users.js run               # run the job now: deactivate + email them
 *   node dist/inactive-users.js reactivate <email> # turn an account back on (gets a fresh 3 months)
 *
 * In production: `docker exec my-hub-worker-1 node dist/inactive-users.js …`.
 */
import 'dotenv-mono/load';
import { reactivateUserByEmail } from '@my-hub/shared/services';
import { logger } from '@my-hub/shared/utils';
import { deactivateInactiveUsers, listInactiveUsers } from '../src/inactive-user-deactivation.js';

const USAGE = 'Usage: inactive-users.js list | run | reactivate <email>';

async function main() {
  const [command, email] = process.argv.slice(2);
  if (command === 'list') {
    const users = await listInactiveUsers();
    logger.info(`[inactive-users] ${users.length} user(s) would be deactivated`);
    for (const u of users) logger.info(`  ${u.email}  last activity ${u.lastActivityAt.toISOString().slice(0, 10)}`);
  } else if (command === 'run') {
    await deactivateInactiveUsers();
  } else if (command === 'reactivate' && email) {
    if (!(await reactivateUserByEmail(email))) throw new Error(`No deactivated user with email ${email}.`);
    logger.info(`[inactive-users] reactivated ${email}`);
  } else {
    throw new Error(USAGE);
  }
}

main()
  .then(() => process.exit(0))
  .catch(err => {
    logger.error(`[inactive-users] ${(err as Error).message}`);
    process.exit(1);
  });
