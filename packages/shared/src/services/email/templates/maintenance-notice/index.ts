import { formatDateTimeInZone } from '../../../../utils/dates';
import { escapeHtml as esc } from '../finance-report-shared';

/** `down`: announces a planned outage; `up`: says the service is back. */
export type MaintenancePhase = 'down' | 'up';

export type MaintenanceNoticeData = {
  phase: MaintenancePhase;
  /** Planned start (down) — required for `down`. */
  start?: Date;
  /** Expected length in minutes (down). */
  minutes?: number;
  /** Optional one-line reason / note, e.g. "Server firmware (BIOS) update". */
  note?: string;
  /** The recipient's timezone (UTC offset like "+2", or IANA); null → UTC. */
  timezone: string | null;
  hubUrl: string;
  unsubscribeUrl?: string;
};

/** Subject, HTML and plain text of a maintenance notice, with times in the recipient's timezone and in UTC. */
export function buildMaintenanceNoticeEmail(d: MaintenanceNoticeData): { subject: string; html: string; text: string } {
  const lines: string[] = [];
  let subject: string;
  let title: string;
  if (d.phase === 'down') {
    if (!d.start || !d.minutes) throw new Error('A "down" notice needs start and minutes.');
    const end = new Date(d.start.getTime() + d.minutes * 60000);
    const local = formatDateTimeInZone(d.start, d.timezone);
    const localEnd = formatDateTimeInZone(end, d.timezone);
    const utc = formatDateTimeInZone(d.start, null);
    const sameDayEnd = localEnd.when.slice(localEnd.when.lastIndexOf(', ') + 2);
    subject = `My HUB maintenance: ${local.when} (${local.zone}), about ${d.minutes} min`;
    title = 'Planned maintenance';
    lines.push(
      `My HUB (the Hub website and the Claude connectors) will be unavailable for planned maintenance.`,
      `When: ${local.when} – ${sameDayEnd} ${local.zone}${local.zone === 'UTC' ? '' : ` (${utc.when} UTC)`}.`,
      `Expected duration: about ${d.minutes} minutes.`,
    );
    if (d.note) lines.push(`Why: ${d.note}.`);
    lines.push(
      'During this time the Hub and the MCP connectors in Claude will not respond. Nothing needs doing on your side, and no data is affected. We will email you again when it is back.',
    );
  } else {
    subject = 'My HUB is back online';
    title = 'Maintenance finished';
    lines.push('The maintenance is finished and My HUB is back online: the Hub and the Claude connectors work again.');
    if (d.note) lines.push(d.note);
    lines.push(
      'If a Claude connector still shows an error, reconnect it or start a new chat. Thanks for your patience.',
    );
  }

  const text = [
    title,
    '',
    ...lines,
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
    ${lines.map(l => `<p${/^When:/.test(l) ? ' class="when"' : ''}>${esc(l)}</p>`).join('\n    ')}
    <p><a href="${esc(d.hubUrl)}" class="btn">Open My HUB</a></p>
    ${d.unsubscribeUrl ? `<p class="note">You get this because you have a My HUB account. <a href="${esc(d.unsubscribeUrl)}">Unsubscribe from maintenance notices</a>.</p>` : ''}
  </div>
</body>
</html>`;
  return { subject, html, text };
}
