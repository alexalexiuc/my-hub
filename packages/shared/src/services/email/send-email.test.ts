import { beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();
vi.mock('./ses-client', () => ({ getSesClient: () => ({ send }) }));
vi.mock('../../config/env', () => ({ sharedEnvConfig: { SES_FROM_EMAIL: 'hub@example.test' } }));
vi.mock('../users/users', () => ({ findUserByEmail: vi.fn() }));

const { sendEmail } = await import('./send-email');
const { findUserByEmail } = await import('../users/users');
const mail = { to: 'user@example.test', subject: 'Hi', html: '<p>Hi</p>' };

describe('sendEmail', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends to active users and to addresses that are not users', async () => {
    vi.mocked(findUserByEmail)
      .mockResolvedValueOnce({ active: true } as never)
      .mockResolvedValueOnce(undefined);
    expect(await sendEmail(mail)).toBe(true);
    expect(await sendEmail(mail)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never mails a deactivated user unless explicitly allowed', async () => {
    vi.mocked(findUserByEmail).mockResolvedValue({ active: false } as never);
    expect(await sendEmail(mail)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(await sendEmail({ ...mail, allowInactiveRecipient: true })).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
