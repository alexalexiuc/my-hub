import { route } from '@/lib/api/route';
import { getCalorieProfile, upsertCalorieProfile, getLatestMeasurementsPerType } from '@my-hub/shared/services';
import { ProfileUpdateSchema } from './profile.schemas';

export const GET = route(async ({ user }) => {
  const [profile, measurements] = await Promise.all([
    getCalorieProfile(user.id),
    getLatestMeasurementsPerType(user.id),
  ]);
  // The profile timezone, so the calories pages share the server's "today" rather than the
  // browser's, which disagrees around midnight whenever the device and the profile differ.
  return { profile: profile ?? null, measurements, timezone: user.timezone };
});

export const PUT = route({ body: ProfileUpdateSchema })(async ({ user, body }) => {
  const updates: Record<string, unknown> = { ...body };

  for (const key of ['goalMinCalories', 'goalMaxCalories'] as const) {
    if (typeof updates[key] === 'number') updates[key] = Math.round(updates[key] as number);
  }

  const profile = await upsertCalorieProfile(user.id, updates);
  return { profile };
});
