'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { Button, Card } from '@/components';
import type { FinishedReceiptScan } from './receipt-scan.schema';

type ReceiptCheckProps = { scan: FinishedReceiptScan; onChanged: (scan: FinishedReceiptScan) => void };

/** What is doubtful about a receipt, until the user says it is right. */
export function ReceiptCheck({ scan, onChanged }: ReceiptCheckProps) {
  const [busy, setBusy] = useState(false);

  if (!scan.needsReview) return null;

  async function confirm() {
    setBusy(true);
    try {
      onChanged(await apiFetch<FinishedReceiptScan>(`/api/finances/receipts/${scan.id}/checked`, { method: 'POST' }));
    } catch {
      // apiFetch has shown the error; the button stays for another try.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="flex items-center gap-3 border-[var(--amber)] py-2 md:border-[var(--amber)]">
      <div className="min-w-0 flex-1">
        <div className="font-semibold">Please check</div>
        {scan.reasons.map(reason => (
          <div key={reason} className="text-[var(--muted)]">
            {reason}
          </div>
        ))}
      </div>
      <Button variant="neutral" size="sm" onClick={confirm} disabled={busy} className="shrink-0">
        Looks right
      </Button>
    </Card>
  );
}
