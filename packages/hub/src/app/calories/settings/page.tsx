'use client';

import { ProfileCard } from '../ProfileCard';
import { PageError, PageLoading } from '../ui';
import { useCalorieProfile } from '../useCalorieProfile';

export default function SettingsPage() {
  const { profile, measurements, loading, error, reload } = useCalorieProfile();

  if (loading) return <PageLoading />;
  if (error) return <PageError error={error} />;

  return (
    <main className="mx-auto max-w-2xl space-y-4">
      <ProfileCard profile={profile} latestMeasurements={measurements} onUpdated={() => reload(true)} />
    </main>
  );
}
