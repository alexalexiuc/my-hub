'use client';

import { useState } from 'react';
import { formatMoney } from '@my-hub/shared/utils';
import { apiFetch } from '@/lib/utils';
import { Button } from '@/components';
import type { FinishedReceiptScan, LinkedPayment } from './receipt-scan.schema';

type ReceiptPaymentProps = { scan: FinishedReceiptScan; onChanged: (scan: FinishedReceiptScan) => void };

/** The payment this receipt was added to, and choosing another one. */
export function ReceiptPayment({ scan, onChanged }: ReceiptPaymentProps) {
  const [options, setOptions] = useState<LinkedPayment[] | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/api/finances/receipts/${scan.id}/payment`;
  const { payment } = scan;

  // Not known: matching failed, or this Hub's answer came without it.
  if (payment === undefined) return null;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch {
      // apiFetch has shown the error; the buttons stay for another try.
    } finally {
      setBusy(false);
    }
  }
  const choose = () => run(async () => setOptions((await apiFetch<{ payments: LinkedPayment[] }>(url)).payments));
  const save = (transactionId: number | null) =>
    run(async () => {
      const res = await apiFetch<{ payment: LinkedPayment | null }>(url, { method: 'PUT', body: { transactionId } });
      setOptions(null);
      onChanged({ ...scan, payment: res.payment });
    });

  const describe = (p: LinkedPayment) => (
    <span className="flex min-w-0 flex-1 items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block truncate">{p.name ?? 'Payment'}</span>
        <span className="block text-xs text-[var(--muted)]">{p.date}</span>
      </span>
      <span className="shrink-0 tabular-nums">{formatMoney(p.amount, p.currency)}</span>
    </span>
  );

  return (
    <section aria-label="Payment" className="flex flex-col gap-1.5 text-[13px] text-[var(--text)]">
      <h3 className="text-xs font-semibold text-[var(--muted)]">{payment ? 'Added to this payment' : 'Payment'}</h3>
      {payment ? (
        <div className="flex rounded-[10px] border border-[var(--border)] bg-[var(--card2)] px-3 py-2">
          {describe(payment)}
        </div>
      ) : (
        <div className="text-[var(--muted)]">This receipt is not added to a payment.</div>
      )}
      {options ? (
        <>
          <h3 className="mt-1.5 text-xs font-semibold text-[var(--muted)]">Choose the payment</h3>
          {options.length === 0 && (
            <div className="text-[var(--muted)]">No payments without a receipt around this date.</div>
          )}
          {options.length > 0 && (
            <div className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--card2)]">
              {options.map(option => (
                <button
                  key={option.id}
                  type="button"
                  disabled={busy}
                  onClick={() => save(option.id)}
                  className="flex w-full cursor-pointer px-3 py-2 text-left disabled:opacity-50"
                >
                  {describe(option)}
                </button>
              ))}
            </div>
          )}
          <Button variant="ghost" size="sm" onClick={() => setOptions(null)} className="self-start">
            Cancel
          </Button>
        </>
      ) : (
        <div className="flex gap-2">
          <Button variant="neutral" size="sm" onClick={choose} disabled={busy}>
            {payment ? 'Change' : 'Choose payment'}
          </Button>
          {payment && (
            <Button variant="ghost" size="sm" onClick={() => save(null)} disabled={busy}>
              Remove
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
