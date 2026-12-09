import { SendEmailCommand } from '@aws-sdk/client-ses';
import juice from 'juice';
import { getSesClient } from './ses-client';
import { sharedEnvConfig } from '../../config/env';
import { omitUndefined } from '../../utils/objects';
import { logger } from '../../utils/logger';
import { findUserByEmail } from '../users/users';

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  /** Optional plain-text part (multipart/alternative); clients without HTML show it. */
  text?: string;
  /** Optional Reply-To address, so a plain reply reaches a person instead of the sending address. */
  replyTo?: string;
  /** Send even when the recipient is a deactivated user. Only for the "account deactivated" notice itself. */
  allowInactiveRecipient?: boolean;
}

/**
 * Sends one email through SES. Never mails a deactivated user (unless `allowInactiveRecipient`): the send is
 * skipped and false returned. Addresses that are not users (e.g. invites) go out as usual.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
  replyTo,
  allowInactiveRecipient,
}: SendEmailParams): Promise<boolean> {
  if (!allowInactiveRecipient && (await findUserByEmail(to))?.active === false) {
    logger.info(`[email] skipped "${subject}": recipient is a deactivated user`);
    return false;
  }
  const fromEmail = sharedEnvConfig.SES_FROM_EMAIL;

  const inlinedHtml = juice(html);

  await getSesClient().send(
    new SendEmailCommand({
      Source: fromEmail,
      Destination: { ToAddresses: [to] },
      ReplyToAddresses: replyTo ? [replyTo] : undefined,
      Message: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: omitUndefined({
          Html: { Data: inlinedHtml, Charset: 'UTF-8' },
          Text: text ? { Data: text, Charset: 'UTF-8' } : undefined,
        }),
      },
    }),
  );
  return true;
}
