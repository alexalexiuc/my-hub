import { cn } from '@/lib/utils';
import { IconButton } from '@/components';
import { CameraOutlineIcon, SpinnerIcon } from '@/components/icons';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { describeScan, formatReceiptAmount, photoVersion } from './receipt-scan.utils';
import type { FinishedReceiptScan, RecentReceiptScan } from './receipt-scan.schema';

type ReceiptScanRowProps = {
  scan: RecentReceiptScan;
  onOpen: (scan: FinishedReceiptScan) => void;
  /** Shows a small picture of the receipt. */
  picture?: boolean;
  /** Offers to replace the photo with a better one. */
  onRetake?: () => void;
};

export function ReceiptScanRow({ scan, onOpen, picture = false, onRetake }: ReceiptScanRowProps) {
  const done = scan.status === ReceiptScanStatuses.Done ? scan : null;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={!done}
        onClick={() => done && onOpen(done)}
        className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left text-[13px] text-[var(--text)] enabled:cursor-pointer"
      >
        {picture && (
          // eslint-disable-next-line @next/next/no-img-element -- a private per-user photo
          <img
            src={`/api/finances/receipts/${scan.id}/thumb${photoVersion(scan)}`}
            alt=""
            loading="lazy"
            className="h-12 w-9 shrink-0 rounded-[6px] bg-[var(--border)] object-cover"
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate">
            {done ? (done.receipt.shop ?? done.receipt.company ?? 'Unknown shop') : 'Receipt'}
          </span>
          <span
            className={cn(
              'flex items-center gap-1.5 text-xs text-[var(--muted)]',
              done?.needsReview && 'text-[var(--amber)]',
              scan.status === ReceiptScanStatuses.Failed && 'text-[var(--red)]',
            )}
          >
            {scan.status === ReceiptScanStatuses.Reading && (
              <>
                <SpinnerIcon className="size-3" />
                Reading…
              </>
            )}
            {scan.status === ReceiptScanStatuses.Failed && 'Could not be read'}
            {done && <span className="truncate">{describeScan(done)}</span>}
          </span>
        </span>
        <span className="shrink-0 text-right">
          {done && done.receipt.total !== null && (
            <span className="block tabular-nums">{formatReceiptAmount(done.receipt.total, done.receipt.currency)}</span>
          )}
          <span className="block text-xs text-[var(--muted)]">
            {done ? (done.receipt.date ?? 'No date') : scan.scannedAt.slice(0, 10)}
          </span>
        </span>
      </button>
      {onRetake && scan.status !== ReceiptScanStatuses.Reading && (
        <IconButton
          variant="ghost"
          label="Retake photo"
          icon={<CameraOutlineIcon className="size-5" />}
          onClick={onRetake}
          className="-mr-2 shrink-0 p-2"
        />
      )}
    </div>
  );
}
