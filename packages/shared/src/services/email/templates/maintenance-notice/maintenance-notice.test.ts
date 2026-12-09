import { describe, expect, it } from 'vitest';
import { buildMaintenanceNoticeEmail } from './index';

const start = new Date('2026-12-09T10:00:00Z');
const base = { hubUrl: 'https://hub.example.test', unsubscribeUrl: 'https://hub.example.test/u?t=1' };

describe('buildMaintenanceNoticeEmail', () => {
  it('shows the start in the user offset timezone and in UTC', () => {
    const m = buildMaintenanceNoticeEmail({ ...base, phase: 'down', start, minutes: 30, timezone: '+2' });
    expect(m.subject).toBe('My HUB maintenance: Wed, 9 Dec 2026, 12:00 (UTC+2), about 30 min');
    expect(m.text).toContain('When: Wed, 9 Dec 2026, 12:00 – 12:30 UTC+2 (Wed, 9 Dec 2026, 10:00 UTC).');
    expect(m.html).toContain('Unsubscribe from maintenance notices');
  });

  it('handles IANA names, half-hour offsets and missing timezones', () => {
    expect(
      buildMaintenanceNoticeEmail({ ...base, phase: 'down', start, minutes: 45, timezone: 'Europe/Chisinau' }).text,
    ).toContain('12:00 – 12:45 UTC+2');
    expect(
      buildMaintenanceNoticeEmail({ ...base, phase: 'down', start, minutes: 30, timezone: '+5:30' }).text,
    ).toContain('15:30 – 16:00 UTC+5:30');
    const utc = buildMaintenanceNoticeEmail({ ...base, phase: 'down', start, minutes: 30, timezone: null });
    expect(utc.text).toContain('When: Wed, 9 Dec 2026, 10:00 – 10:30 UTC.');
  });

  it('escapes the note and builds the all-clear', () => {
    const down = buildMaintenanceNoticeEmail({
      ...base,
      phase: 'down',
      start,
      minutes: 30,
      note: '<b>BIOS</b>',
      timezone: '+2',
    });
    expect(down.html).toContain('&lt;b&gt;BIOS&lt;/b&gt;');
    const up = buildMaintenanceNoticeEmail({ ...base, phase: 'up', timezone: '+2' });
    expect(up.subject).toBe('My HUB is back online');
    expect(() => buildMaintenanceNoticeEmail({ ...base, phase: 'down', timezone: null })).toThrow();
  });
});
