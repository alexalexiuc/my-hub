import {
  buildAccountDeactivatedEmail,
  deactivateUser,
  findInactiveUsers,
  sendEmail,
  type InactiveUser,
} from '@my-hub/shared/services';
import { CONTACT_EMAIL, INACTIVE_USER_DEACTIVATION_MONTHS } from '@my-hub/shared/constants';
import { logger } from '@my-hub/shared/utils';

/** Active users the job would deactivate now (no Hub/MCP request, signup or reactivation in the window). */
export function listInactiveUsers(): Promise<InactiveUser[]> {
  return findInactiveUsers(INACTIVE_USER_DEACTIVATION_MONTHS);
}

/** Deactivates every user idle for INACTIVE_USER_DEACTIVATION_MONTHS and emails them where to write to get back in. */
export async function deactivateInactiveUsers(): Promise<void> {
  const months = INACTIVE_USER_DEACTIVATION_MONTHS;
  const inactive = await listInactiveUsers();
  if (!inactive.length) return;
  logger.info(`[worker] inactive-user-deactivation: ${inactive.length} user(s) idle for ${months}+ months`);

  for (const user of inactive) {
    try {
      if (!(await deactivateUser(user.id))) continue;
      logger.info(`[worker]   deactivated ${user.id} (last activity ${user.lastActivityAt.toISOString()})`);
      await sendEmail({
        to: user.email,
        replyTo: CONTACT_EMAIL,
        allowInactiveRecipient: true,
        ...buildAccountDeactivatedEmail({ months, contactEmail: CONTACT_EMAIL }),
      });
    } catch (err) {
      logger.error(`[worker] inactive-user-deactivation failed for user ${user.id}:`, err);
    }
  }
}
