'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, Modal } from '@/components';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptPayment } from './ReceiptPayment';
import { ReceiptPhotos, receiptPhotoUrls } from './ReceiptPhotos';
import { ReceiptScanResult } from './ReceiptScanResult';
import { ReceiptScanRow } from './ReceiptScanRow';
import { photoErrorMessage, sendReceiptPhoto } from './sendReceiptPhoto';
import { useReceiptScans } from './useReceiptScans';
import type { FinishedReceiptScan, RecentReceiptScan } from './receipt-scan.schema';

/** Every receipt the user has scanned, with the ones still being read on top. */
export function ReceiptHistory() {
  const { scans, more, failed, loadingMore, loadMore, update, showReading } = useReceiptScans();
  const [open, setOpen] = useState<FinishedReceiptScan | null>(null);
  const retakeRef = useRef<HTMLInputElement>(null);
  const retakeId = useRef<string | null>(null);

  function showChange(scan: FinishedReceiptScan) {
    setOpen(scan);
    update(scan);
  }

  function askRetake(id: string) {
    retakeId.current = id;
    retakeRef.current?.click();
  }

  async function handleRetake(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same photo can be picked again
    const id = retakeId.current;
    if (!file || !id) return;
    const sending = toast.loading('Sending the new photo…');
    try {
      await sendReceiptPhoto(`/api/finances/receipts/${id}/retake`, file);
      showReading(id);
      toast.success('The new photo is being read.', { id: sending });
    } catch (err) {
      toast.error(`The photo was not replaced: ${photoErrorMessage(err)}`, { id: sending });
    }
  }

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
      <input
        ref={retakeRef}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Take a new photo of the receipt"
        className="hidden"
        onChange={handleRetake}
      />
      {groups.map(({ title, items }) => (
        <section key={title} aria-label={title} className="flex flex-col gap-1.5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">{title}</h2>
          <Card className="divide-y divide-[var(--border)] py-0">
            {items.map(scan => (
              <ReceiptScanRow key={scan.id} scan={scan} onOpen={setOpen} onRetake={() => askRetake(scan.id)} picture />
            ))}
          </Card>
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
            <ReceiptScanResult scan={open} onChanged={showChange} />
            <ReceiptPayment key={open.id} scan={open} onChanged={showChange} />
          </div>
        </Modal>
      )}
    </>
  );
}
