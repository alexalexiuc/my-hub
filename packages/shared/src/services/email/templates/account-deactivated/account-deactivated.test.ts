import { describe, expect, it } from 'vitest';
import { buildAccountDeactivatedEmail } from './index';

describe('buildAccountDeactivatedEmail', () => {
  it('says why, that data is kept, and where to write', () => {
    const m = buildAccountDeactivatedEmail({ months: 3, contactEmail: 'owner@example.test' });
    expect(m.subject).toBe('Your My HUB account was deactivated');
    expect(m.text).toContain('has not been used for 3 months');
    expect(m.text).toContain('nothing was deleted');
    expect(m.text).toContain('Write to owner@example.test');
    expect(m.html).toContain('href="mailto:owner@example.test?subject=Reactivate%20my%20My%20HUB%20account"');
  });
});
