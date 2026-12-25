'use client';

import { useState } from 'react';
import { formatMoney } from '@my-hub/shared/utils';
import { apiFetch } from '@/lib/utils';
import { Button, Select } from '@/components';
import type { FinishedReceiptScan, LinkedPayment } from './receipt-scan.schema';

type Options = { payments: LinkedPayment[]; accounts: { id: number; name: string }[]; accountId: number | null };

type ReceiptPaymentProps = { scan: FinishedReceiptScan; onChanged: (scan: FinishedReceiptScan) => void };

/** The payment this receipt was added to, and choosing another one or adding a new one. */
export function ReceiptPayment({ scan, onChanged }: ReceiptPaymentProps) {
  const [options, setOptions] = useState<Options | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/api/finances/receipts/${scan.id}/payment`;
  const { payment, paymentAdded, waiting } = scan;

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
  const choose = () =>
    run(async () => {
      const loaded = await apiFetch<Options>(url);
      setOptions(loaded);
      setAccountId(loaded.accountId);
    });
  const save = (method: 'PUT' | 'POST', body: { transactionId: number | null } | { accountId: number }) =>
    run(async () => {
      const res = await apiFetch<{ payment: LinkedPayment | null }>(url, { method, body });
      setOptions(null);
      onChanged({ ...scan, payment: res.payment, paymentAdded: method === 'POST', waiting: false });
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
      <h3 className="text-xs font-semibold text-[var(--muted)]">
        {!payment ? 'Payment' : paymentAdded ? 'Added as a new payment' : 'Added to this payment'}
      </h3>
      {payment ? (
        <div className="flex rounded-[10px] border border-[var(--border)] bg-[var(--card2)] px-3 py-2">
          {describe(payment)}
        </div>
      ) : (
        <div className="text-[var(--muted)]">
          {waiting
            ? 'Waiting for the bank’s message. If none comes within an hour, a payment is added from this receipt.'
            : 'This receipt has no payment yet.'}
        </div>
      )}
      {options ? (
        <>
          {!payment && (
            <>
              <h3 className="mt-1.5 text-xs font-semibold text-[var(--muted)]">Add a new payment</h3>
              <div className="flex gap-2">
                <Select
                  aria-label="Account"
                  className="min-w-0 flex-1"
                  value={accountId ?? ''}
                  onChange={event => setAccountId(Number(event.target.value) || null)}
                  options={options.accounts.map(account => ({ value: account.id, label: account.name }))}
                >
                  <option value="">Choose the account</option>
                </Select>
                <Button
                  variant="accent"
                  disabled={busy || accountId === null}
                  onClick={() => accountId !== null && save('POST', { accountId })}
                >
                  Add
                </Button>
              </div>
            </>
          )}
          <h3 className="mt-1.5 text-xs font-semibold text-[var(--muted)]">
            {payment ? 'Choose another payment' : 'Or choose one that is already there'}
          </h3>
          {options.payments.length === 0 && (
            <div className="text-[var(--muted)]">No payments without a receipt around this date.</div>
          )}
          {options.payments.length > 0 && (
            <div className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--card2)]">
              {options.payments.map(option => (
                <button
                  key={option.id}
                  type="button"
                  disabled={busy}
                  onClick={() => save('PUT', { transactionId: option.id })}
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
            {payment ? 'Change' : 'Add or choose payment'}
          </Button>
          {payment && (
            <Button variant="ghost" size="sm" onClick={() => save('PUT', { transactionId: null })} disabled={busy}>
              {paymentAdded ? 'Delete payment' : 'Remove'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
