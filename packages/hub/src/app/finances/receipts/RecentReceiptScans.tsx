'use client';

import { Button } from '@/components';
import { ReceiptScanRow } from './ReceiptScanRow';
import { useReceiptScans } from './useReceiptScans';
import type { FinishedReceiptScan } from './receipt-scan.schema';

const SHOWN = 5;

type RecentReceiptScansProps = { onOpen: (scan: FinishedReceiptScan) => void; onSeeAll: () => void };

/** The last few scans, in the scan window. */
export function RecentReceiptScans({ onOpen, onSeeAll }: RecentReceiptScansProps) {
  const { scans } = useReceiptScans();

  // Also when they could not be loaded: the list is an extra, taking a photo works without it.
  if (!scans?.length) return null;

  return (
    <section aria-label="Recent receipts" className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-[var(--muted)]">Recent receipts</h3>
      <div className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--card2)]">
        {scans.slice(0, SHOWN).map(scan => (
          <ReceiptScanRow key={scan.id} scan={scan} onOpen={onOpen} />
        ))}
      </div>
      <Button variant="ghost" size="sm" onClick={onSeeAll} className="self-center">
        See all receipts
      </Button>
    </section>
  );
}
