import { formatDateTimeInZone } from '../../../../utils/dates';
import { escapeHtml as esc } from '../finance-report-shared';

export type MaintenanceNoticeData = (
  | {
      /** Announces a planned outage. */
      phase: 'down';
      /** Planned start. */
      start: Date;
      /** Expected length in minutes. */
      minutes: number;
    }
  | {
      /** Says the service is back. */
      phase: 'up';
    }
) & {
  /** Optional one-line reason / note, e.g. "Server firmware (BIOS) update". */
  note?: string;
  /** The recipient's timezone (UTC offset like "+2", or IANA); null → UTC. */
  timezone: string | null;
  hubUrl: string;
  unsubscribeUrl?: string;
};

export type MaintenancePhase = MaintenanceNoticeData['phase'];

type Line = { text: string; emphasis?: boolean };

function downContent(d: Extract<MaintenanceNoticeData, { phase: 'down' }>) {
  const local = formatDateTimeInZone(d.start, d.timezone);
  const end = formatDateTimeInZone(new Date(d.start.getTime() + d.minutes * 60000), d.timezone);
  const utc = local.zone === 'UTC' ? '' : ` (${formatDateTimeInZone(d.start, null).when} UTC)`;
  const lines: Line[] = [
    { text: 'My HUB (the Hub website and the Claude connectors) will be unavailable for planned maintenance.' },
    { text: `When: ${local.when} – ${end.time} ${local.zone}${utc}.`, emphasis: true },
    { text: `Expected duration: about ${d.minutes} minutes.` },
    ...(d.note ? [{ text: `Why: ${d.note}.` }] : []),
    {
      text: 'During this time the Hub and the MCP connectors in Claude will not respond. Nothing needs doing on your side, and no data is affected. We will email you again when it is back.',
    },
  ];
  return {
    subject: `My HUB maintenance: ${local.when} (${local.zone}), about ${d.minutes} min`,
    title: 'Planned maintenance',
    lines,
  };
}

function upContent(d: MaintenanceNoticeData) {
  const lines: Line[] = [
    { text: 'The maintenance is finished and My HUB is back online: the Hub and the Claude connectors work again.' },
    ...(d.note ? [{ text: d.note }] : []),
    { text: 'If a Claude connector still shows an error, reconnect it or start a new chat. Thanks for your patience.' },
  ];
  return { subject: 'My HUB is back online', title: 'Maintenance finished', lines };
}

/** Subject, HTML and plain text of a maintenance notice, with times in the recipient's timezone and in UTC. */
export function buildMaintenanceNoticeEmail(d: MaintenanceNoticeData): { subject: string; html: string; text: string } {
  const { subject, title, lines } = d.phase === 'down' ? downContent(d) : upContent(d);

  const text = [
    title,
    '',
    ...lines.map(l => l.text),
    '',
    d.hubUrl,
    ...(d.unsubscribeUrl ? ['', `Unsubscribe from maintenance notices: ${d.unsubscribeUrl}`] : []),
  ].join('\n');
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
    .when { color: #fafafa; font-weight: 600; }
    .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 16px; }
    .down { background-color: #422006; color: #fbbf24; }
    .up { background-color: #052e16; color: #4ade80; }
    .btn { display: inline-block; padding: 10px 20px; background-color: #4f46e5; color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600; }
    .note { font-size: 12px; color: #71717a; margin-top: 24px; }
    .note a { color: #71717a; }
  </style>
</head>
<body>
  <div class="container">
    <span class="badge ${d.phase}">${d.phase === 'down' ? 'Scheduled downtime' : 'Back online'}</span>
    <h1>${esc(title)}</h1>
    ${lines.map(l => `<p${l.emphasis ? ' class="when"' : ''}>${esc(l.text)}</p>`).join('\n    ')}
    <p><a href="${esc(d.hubUrl)}" class="btn">Open My HUB</a></p>
    ${d.unsubscribeUrl ? `<p class="note">You get this because you have a My HUB account. <a href="${esc(d.unsubscribeUrl)}">Unsubscribe from maintenance notices</a>.</p>` : ''}
  </div>
</body>
</html>`;
  return { subject, html, text };
}
