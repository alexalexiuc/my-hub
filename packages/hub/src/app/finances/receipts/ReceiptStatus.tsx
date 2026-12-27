import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CheckOutlineIcon, ClockOutlineIcon, ReceiptOutlineIcon } from '@/components/icons';
import type { FinishedReceiptScan } from './receipt-scan.schema';

type ReceiptStatusProps = { scan: FinishedReceiptScan };

/** The answer the user is looking for first: what became of this receipt. */
export function ReceiptStatus({ scan: { payment, paymentAdded, waiting } }: ReceiptStatusProps) {
  // Not known: matching failed, or this Hub's answer came without it.
  if (payment === undefined) return null;

  let title = 'No payment yet';
  let hint: string | null = 'Add one below, or choose one that is already there.';
  let icon: ReactNode = <ReceiptOutlineIcon className="size-5" />;
  if (payment) {
    title = paymentAdded ? 'Added as a new payment' : 'Added to your payment';
    hint = null;
    icon = <CheckOutlineIcon className="size-5" />;
  } else if (waiting) {
    title = 'Waiting for the bank’s message';
    hint = 'If none comes within an hour, a payment is added from this receipt.';
    icon = <ClockOutlineIcon className="size-5" />;
  }

  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-2xl px-3.5 py-3',
        payment ? 'bg-[var(--green-d)]' : 'bg-[var(--card2)]',
      )}
    >
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full',
          payment ? 'bg-[var(--green)] text-[var(--bg)]' : 'bg-[var(--card3)] text-[var(--text)]',
        )}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-base font-semibold text-[var(--text)]">{title}</div>
        {hint && <div className="text-xs text-[var(--muted)]">{hint}</div>}
      </div>
    </div>
  );
}
