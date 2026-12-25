'use client';

import { useEffect, useState } from 'react';
import { apiFetch, cn } from '@/lib/utils';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { formatReceiptAmount } from './receipt-scan.utils';
import type { FinishedReceiptScan, RecentReceiptScan } from './receipt-scan.schema';

const REFRESH_MS = 5000;

type RecentReceiptScansProps = { onOpen: (scan: FinishedReceiptScan) => void };

/** Scans the user can look over later. Refreshes itself while one is still being read. */
export function RecentReceiptScans({ onOpen }: RecentReceiptScansProps) {
  const [scans, setScans] = useState<RecentReceiptScan[]>([]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function load() {
      try {
        const res = await apiFetch<{ scans: RecentReceiptScan[] }>('/api/finances/receipts/recent', {
          silentToast: true,
        });
        if (stopped) return;
        setScans(res.scans);
        if (res.scans.some(scan => scan.status === ReceiptScanStatuses.Reading)) timer = setTimeout(load, REFRESH_MS);
      } catch {
        // The list is an extra: taking a photo works without it.
      }
    }
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  if (scans.length === 0) return null;

  return (
    <section aria-label="Recent receipts" className="flex flex-col gap-1.5 text-[13px]">
      <h3 className="text-xs font-semibold text-[var(--muted)]">Recent receipts</h3>
      <div className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--card2)]">
        {scans.map(scan => {
          const done = scan.status === ReceiptScanStatuses.Done ? scan : null;
          return (
            <button
              key={scan.id}
              type="button"
              disabled={!done}
              onClick={() => done && onOpen(done)}
              className="flex w-full items-center gap-3 px-3 py-2 text-left text-[var(--text)] enabled:cursor-pointer"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  {done ? (done.receipt.shop ?? done.receipt.company ?? 'Unknown shop') : 'Receipt'}
                </span>
                <span
                  className={cn(
                    'block text-xs text-[var(--muted)]',
                    done?.needsReview && 'text-[var(--amber)]',
                    scan.status === ReceiptScanStatuses.Failed && 'text-[var(--red)]',
                  )}
                >
                  {scan.status === ReceiptScanStatuses.Reading && 'Reading…'}
                  {scan.status === ReceiptScanStatuses.Failed && 'Could not be read'}
                  {done && (done.needsReview ? 'Approved, worth a look' : 'Approved')}
                </span>
              </span>
              <span className="shrink-0 text-right">
                {done && done.receipt.total !== null && (
                  <span className="block tabular-nums">
                    {formatReceiptAmount(done.receipt.total, done.receipt.currency)}
                  </span>
                )}
                <span className="block text-xs text-[var(--muted)]">
                  {done ? (done.receipt.date ?? 'No date') : scan.scannedAt.slice(0, 10)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
