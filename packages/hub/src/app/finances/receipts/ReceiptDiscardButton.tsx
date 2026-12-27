'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { Button, ConfirmModal } from '@/components';
import { TrashOutlineIcon } from '@/components/icons';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { RECEIPT_DISCARDED_EVENT } from './receiptScanEvents';
import type { ReceiptScan } from './receipt-scan.schema';

type ReceiptDiscardButtonProps = {
  id: string;
  /** What is known about the scan, to say what happens to its payment. */
  scan?: ReceiptScan;
  onDiscarded: () => void;
};

/** Deletes a scan for good, after asking, and tells the lists on the page. */
export function ReceiptDiscardButton({ id, scan, onDiscarded }: ReceiptDiscardButtonProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  let payment = '';
  if (scan?.status === ReceiptScanStatuses.Done && scan.payment) {
    payment = scan.paymentAdded
      ? ' The payment made from it is deleted too.'
      : ' Your payment stays, without the items from this receipt.';
  }

  async function discard() {
    setBusy(true);
    try {
      await apiFetch(`/api/finances/receipts/${id}`, { method: 'DELETE' });
      window.dispatchEvent(new CustomEvent(RECEIPT_DISCARDED_EVENT, { detail: id }));
      setAsking(false);
      onDiscarded();
    } catch {
      // apiFetch has shown the error; the question stays for another try.
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        onClick={() => setAsking(true)}
        className="flex items-center gap-1.5 text-[var(--red)] hover:text-[var(--red)]"
      >
        <TrashOutlineIcon />
        Discard scan
      </Button>
      {asking && (
        <ConfirmModal
          title="Discard this scan?"
          message={`The photo and what was read from it are deleted for good.${payment}`}
          confirmLabel="Discard"
          onConfirm={discard}
          onCancel={() => setAsking(false)}
          loading={busy}
        />
      )}
    </>
  );
}
