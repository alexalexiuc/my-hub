'use client';

import { useState } from 'react';
import { formatMoney } from '@my-hub/shared/utils';
import { apiFetch } from '@/lib/utils';
import { Button, Card, Select } from '@/components';
import { BankCardOutlineIcon, PlusOutlineIcon } from '@/components/icons';
import { ReceiptActionRow } from './ReceiptActionRow';
import type { FinishedReceiptScan, LinkedPayment } from './receipt-scan.schema';

type PaymentOption = LinkedPayment & { hasReceipt: boolean };
type Options = { payments: PaymentOption[]; accounts: { id: number; name: string }[]; accountId: number | null };

type ReceiptPaymentProps = { scan: FinishedReceiptScan; onChanged: (scan: FinishedReceiptScan) => void };

/** The payment this receipt was added to, and choosing another one or adding a new one. */
export function ReceiptPayment({ scan, onChanged }: ReceiptPaymentProps) {
  const [options, setOptions] = useState<Options | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/api/finances/receipts/${scan.id}/payment`;
  const { payment, paymentAdded } = scan;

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

  const describe = (p: LinkedPayment, hint?: string) => (
    <span className="flex min-w-0 flex-1 items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block truncate">{p.name ?? 'Payment'}</span>
        <span className="block text-xs text-[var(--muted)]">{[p.date, hint].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="shrink-0 tabular-nums">{formatMoney(p.amount, p.currency)}</span>
    </span>
  );

  return (
    <section aria-label="Payment" className="flex flex-col gap-1.5 text-[13px] text-[var(--text)]">
      {options ? (
        <>
          {payment && (
            <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--accent)] bg-[var(--card2)] py-2 pr-2 pl-3.5">
              {describe(payment, 'now')}
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 text-[var(--red)] hover:text-[var(--red)]"
                onClick={() => save('PUT', { transactionId: null })}
                disabled={busy}
              >
                {paymentAdded ? 'Delete' : 'Remove'}
              </Button>
            </div>
          )}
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
          <div className="mt-1.5 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--muted)]">
              {payment ? 'Choose another payment' : 'Or choose one that is already there'}
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setOptions(null)}>
              Cancel
            </Button>
          </div>
          {options.payments.length === 0 && <div className="text-[var(--muted)]">No payments around this date.</div>}
          {options.payments.length > 0 && (
            <Card compact className="divide-y divide-[var(--border)] bg-[var(--card2)] p-0">
              {options.payments.map(option => (
                <button
                  key={option.id}
                  type="button"
                  disabled={busy}
                  onClick={() => save('PUT', { transactionId: option.id })}
                  className="flex w-full cursor-pointer px-3.5 py-2 text-left disabled:opacity-50"
                >
                  {describe(option, option.hasReceipt ? 'has a receipt' : undefined)}
                </button>
              ))}
            </Card>
          )}
        </>
      ) : (
        <ReceiptActionRow
          icon={payment ? <BankCardOutlineIcon /> : <PlusOutlineIcon />}
          title={payment ? (payment.name ?? 'Payment') : 'Add or choose payment'}
          hint={payment ? `${payment.date} · tap to change` : undefined}
          value={payment ? formatMoney(payment.amount, payment.currency) : undefined}
          onClick={choose}
          disabled={busy}
        />
      )}
    </section>
  );
}
