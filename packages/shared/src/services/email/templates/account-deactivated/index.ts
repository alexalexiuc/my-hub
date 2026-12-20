import { escapeHtml as esc } from '../finance-report-shared';

export interface AccountDeactivatedData {
  /** Months without activity that triggered the deactivation. */
  months: number;
  /** Address the user writes to for getting the account back. */
  contactEmail: string;
}

/** Subject, HTML and plain text of the email sent when the inactivity job turns an account off. */
export function buildAccountDeactivatedEmail(d: AccountDeactivatedData): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = 'Your My HUB account was deactivated';
  const title = 'Account deactivated';
  const lines = [
    `Your My HUB account has not been used for ${d.months} months (no Hub visits and no Claude connector use), so it was deactivated. You can no longer sign in to the Hub, and the Claude connectors stop working for it.`,
    'Your data is kept as it is: nothing was deleted.',
    `Want it back? Write to ${d.contactEmail} (or just reply to this email) and the account will be turned on again.`,
  ];
  const mailto = `mailto:${d.contactEmail}?subject=${encodeURIComponent('Reactivate my My HUB account')}`;

  const text = [title, '', ...lines].join('\n');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #09090b; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #e4e4e7; }
    .container { max-width: 520px; margin: 40px auto; padding: 32px; background-color: #18181b; border: 1px solid #27272a; border-radius: 12px; }
    h1 { margin: 0 0 16px; font-size: 22px; font-weight: 700; color: #fafafa; }
    p { margin: 0 0 16px; font-size: 15px; line-height: 1.6; color: #a1a1aa; }
    .btn { display: inline-block; padding: 10px 20px; background-color: #4f46e5; color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <h1>${esc(title)}</h1>
    ${lines.map(l => `<p>${esc(l)}</p>`).join('\n    ')}
    <p><a href="${esc(mailto)}" class="btn">Ask to reactivate</a></p>
  </div>
</body>
</html>`;
  return { subject, html, text };
}
