'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, Modal } from '@/components';
import { CameraOutlineIcon } from '@/components/icons';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptDiscardButton } from './ReceiptDiscardButton';
import { ReceiptPhotos, receiptPhotoUrls } from './ReceiptPhotos';
import { ReceiptScanResult } from './ReceiptScanResult';
import { ReceiptScanRow } from './ReceiptScanRow';
import { photoErrorMessage, sendReceiptPhoto } from './sendReceiptPhoto';
import { useReceiptScans } from './useReceiptScans';
import type { ReceiptQuery } from './receipt-filter.utils';
import type { FinishedReceiptScan, ReceiptScan, RecentReceiptScan } from './receipt-scan.schema';

type ReceiptHistoryProps = {
  /** Shows only the receipts that fit. */
  filter?: ReceiptQuery;
};

/** The receipts the user has scanned, with the ones still being read on top. */
export function ReceiptHistory({ filter }: ReceiptHistoryProps) {
  const { scans, more, failed, loadingMore, loadMore, update, showReading } = useReceiptScans(filter);
  const [open, setOpen] = useState<ReceiptScan | null>(null);
  const retakeRef = useRef<HTMLInputElement>(null);

  function showChange(scan: FinishedReceiptScan) {
    setOpen(scan);
    update(scan);
  }

  async function handleRetake(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same photo can be picked again
    if (!file || !open) return;
    const { id } = open;
    setOpen(null);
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
    const filtered = Object.keys(filter ?? {}).length > 0;
    return (
      <div className="text-[13px] text-[var(--muted)]">
        {filtered ? 'No receipts match these filters.' : 'Nothing here yet. Scan a receipt to add the first.'}
      </div>
    );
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
          <Card className="divide-y divide-[var(--border)] py-0">
            {items.map(scan => (
              <ReceiptScanRow key={scan.id} scan={scan} onOpen={setOpen} onOpenFailed={setOpen} />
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
            {open.status === ReceiptScanStatuses.Done ? (
              <ReceiptScanResult key={open.id} scan={open} onChanged={showChange} />
            ) : (
              <>
                <ReceiptPhotos urls={receiptPhotoUrls(open)} startOpen />
                <div className="text-center text-[13px] text-[var(--red)]">This receipt could not be read.</div>
              </>
            )}
            <input
              ref={retakeRef}
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Take a new photo of the receipt"
              className="hidden"
              onChange={handleRetake}
            />
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="neutral"
                onClick={() => retakeRef.current?.click()}
                className="flex items-center gap-1.5"
              >
                <CameraOutlineIcon />
                Retake photo
              </Button>
              <ReceiptDiscardButton id={open.id} scan={open} onDiscarded={() => setOpen(null)} />
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
