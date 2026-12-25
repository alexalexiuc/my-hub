'use client';

import { useState } from 'react';
import { Button, Modal } from '@/components';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptPayment } from './ReceiptPayment';
import { ReceiptPhotos, receiptPhotoUrls } from './ReceiptPhotos';
import { ReceiptScanResult } from './ReceiptScanResult';
import { ReceiptScanRow } from './ReceiptScanRow';
import { useReceiptScans } from './useReceiptScans';
import type { FinishedReceiptScan, RecentReceiptScan } from './receipt-scan.schema';

/** Every receipt the user has scanned, with the ones still being read on top. */
export function ReceiptHistory() {
  const { scans, more, failed, loadingMore, loadMore, update } = useReceiptScans();
  const [open, setOpen] = useState<FinishedReceiptScan | null>(null);

  if (!scans) {
    return failed ? (
      <div role="alert" className="text-[13px] text-[var(--red)]">
        The receipts could not be loaded.
      </div>
    ) : (
      <div role="status" className="h-40 animate-pulse rounded-[10px] bg-[var(--card2)]">
        <span className="sr-only">Loading receipts</span>
      </div>
    );
  }
  if (scans.length === 0) {
    return <div className="text-[13px] text-[var(--muted)]">Nothing here yet. Tap Scan receipt to add the first.</div>;
  }

  const isReading = (scan: RecentReceiptScan) => scan.status === ReceiptScanStatuses.Reading;
  const groups = [
    { title: 'Being read', items: scans.filter(isReading) },
    { title: 'Scanned', items: scans.filter(scan => !isReading(scan)) },
  ].filter(group => group.items.length > 0);

  return (
    <>
      {groups.map(({ title, items }) => (
        <section key={title} aria-label={title} className="flex flex-col gap-1.5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">{title}</h2>
          <div className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--card)]">
            {items.map(scan => (
              <ReceiptScanRow key={scan.id} scan={scan} onOpen={setOpen} picture />
            ))}
          </div>
        </section>
      ))}
      {more && (
        <Button variant="neutral" onClick={loadMore} disabled={loadingMore} className="self-center">
          {loadingMore ? 'Loading…' : 'Load more'}
        </Button>
      )}
      {open && (
        <Modal title="Receipt" onClose={() => setOpen(null)} className="md:max-w-[460px]">
          <div className="flex flex-col gap-4">
            <ReceiptPhotos urls={receiptPhotoUrls(open)} />
            <ReceiptScanResult scan={open} />
            <ReceiptPayment
              key={open.id}
              scan={open}
              onChanged={scan => {
                setOpen(scan);
                update(scan);
              }}
            />
          </div>
        </Modal>
      )}
    </>
  );
}
