import type { ReactNode } from 'react';
import { ChevronRightOutlineIcon } from '@/components/icons';

type ReceiptActionRowProps = {
  icon: ReactNode;
  title: string;
  hint?: string;
  /** Shown before the arrow, e.g. an amount. */
  value?: string;
  disabled?: boolean;
  onClick: () => void;
};

/** A thing the user can do with a receipt, as a full-width row that opens something. */
export function ReceiptActionRow({ icon, title, hint, value, disabled, onClick }: ReceiptActionRowProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--card2)] px-3.5 py-2.5 text-left text-[var(--muted)] transition hover:border-[var(--accent)] disabled:cursor-default disabled:opacity-50"
    >
      <span className="shrink-0 [&>svg]:size-[22px]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-[var(--text)]">{title}</span>
        {hint && <span className="block text-xs">{hint}</span>}
      </span>
      {value && <span className="shrink-0 text-sm text-[var(--text)] tabular-nums">{value}</span>}
      <ChevronRightOutlineIcon className="shrink-0" />
    </button>
  );
}
