'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { IconButton } from '@/components/IconButton';
import { PageHeader } from '@/components/PageHeader';
import { CalendarIcon } from '@/components/icons';
import { PERIODS, PeriodReport, parsePeriodParam } from '../ReportView';

/**
 * Standalone weekly report — the "view in app" target of the emailed weekly report, which
 * deep-links it with `?weekStart=`. Without the param it opens on the week in progress, like the
 * tabbed page and as the spec asks; the email always names the week it covers.
 */
function WeeklyReportContent() {
  const initialStart = parsePeriodParam(useSearchParams().get('weekStart'));

  return (
    <main className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Weekly Report"
        backHref="/calories"
        backLabel="← Calories"
        actions={<IconButton href="/calories/reports/monthly" label="Monthly Reports" icon={<CalendarIcon />} />}
      />
      <PeriodReport config={PERIODS.weekly} initialStart={initialStart} />
    </main>
  );
}

export default function WeeklyReportPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-3xl py-6">
          <p className="text-sm text-[var(--muted)]">Loading…</p>
        </main>
      }
    >
      <WeeklyReportContent />
    </Suspense>
  );
}
