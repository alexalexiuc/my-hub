import { SendEmailCommand } from '@aws-sdk/client-ses';
import juice from 'juice';
import { getSesClient } from './ses-client';
import { sharedEnvConfig } from '../../config/env';
import { omitUndefined } from '../../utils/objects';

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  /** Optional plain-text part (multipart/alternative); clients without HTML show it. */
  text?: string;
}

export async function sendEmail({ to, subject, html, text }: SendEmailParams): Promise<void> {
  const fromEmail = sharedEnvConfig.SES_FROM_EMAIL;

  const inlinedHtml = juice(html);

  await getSesClient().send(
    new SendEmailCommand({
      Source: fromEmail,
      Destination: { ToAddresses: [to] },
      Message: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: omitUndefined({
          Html: { Data: inlinedHtml, Charset: 'UTF-8' },
          Text: text ? { Data: text, Charset: 'UTF-8' } : undefined,
        }),
      },
    }),
  );
}
