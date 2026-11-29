import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUT } from './route';

const { mockGetAuthUser, mockInvalidate, mockUpdateUserProfile } = vi.hoisted(() => ({
  mockGetAuthUser: vi.fn(),
  mockInvalidate: vi.fn(async () => undefined),
  mockUpdateUserProfile: vi.fn(),
}));

vi.mock('@/lib/auth-user', () => ({
  getAuthUser: mockGetAuthUser,
  invalidateAuthUserCacheByEmail: mockInvalidate,
}));
vi.mock('@my-hub/shared/services', () => ({
  findUserById: vi.fn(),
  updateUserProfile: mockUpdateUserProfile,
}));
vi.mock('@/config/env', () => ({ hubEnvConfig: { PRINT_PAYLOADS: false } }));
vi.mock('@/lib/api/with-error-logging', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/with-error-logging')>('@/lib/api/with-error-logging');
  return { ...actual, writeApiLog: vi.fn(async () => undefined) };
});

function put(body: unknown) {
  return PUT(
    new Request('https://hub.local/api/users/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

describe('PUT /api/users/profile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'u1', name: 'U', email: 'u@test.local', timezone: null });
    mockUpdateUserProfile.mockResolvedValue({ id: 'u1', email: 'u@test.local', timezone: '+2' });
  });

  // Routes read the timezone off the cached auth user, so without this the old "today" stayed in
  // use (menus, meal and weigh-in dates) until the cache expired.
  it('clears the cached auth user after saving, so the next request sees the new timezone', async () => {
    const response = await put({ timezone: '+2' });

    expect(response.status).toBe(200);
    expect(mockUpdateUserProfile).toHaveBeenCalledWith('u1', { timezone: '+2' });
    expect(mockInvalidate).toHaveBeenCalledWith('u@test.local');
    expect(mockInvalidate.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockUpdateUserProfile.mock.invocationCallOrder[0]!,
    );
  });

  it('leaves the cache alone when the save is refused', async () => {
    const response = await put({ timezone: 'Mars/Olympus' });

    expect(response.status).toBe(400);
    expect(mockInvalidate).not.toHaveBeenCalled();
  });
});
