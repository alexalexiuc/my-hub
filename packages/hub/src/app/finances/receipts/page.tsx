'use client';

import { ReceiptHistory } from './ReceiptHistory';
import { useReceiptScanEnabled } from './useReceiptScanEnabled';

export default function ReceiptsPage() {
  const enabled = useReceiptScanEnabled();
  return (
    <div className="flex flex-col gap-[14px]">
      <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">Receipts</h1>
      {enabled && <ReceiptHistory />}
      {enabled === false && (
        <div className="text-[13px] text-[var(--muted)]">Receipt scanning is not available for your account.</div>
      )}
    </div>
  );
}
