import { CheckOutlineIcon } from '@/components/icons';
import { ReceiptCheck } from './ReceiptCheck';
import { ReceiptPayment } from './ReceiptPayment';
import { ReceiptPhotos, receiptPhotoUrls } from './ReceiptPhotos';
import { ReceiptStatus } from './ReceiptStatus';
import { formatReceiptAmount, mergeSameItems } from './receipt-scan.utils';
import type { FinishedReceiptScan } from './receipt-scan.schema';

type ReceiptScanResultProps = {
  scan: FinishedReceiptScan;
  onChanged: (scan: FinishedReceiptScan) => void;
  /** The photo as it was taken, shown when the stored one does not load. */
  fallback?: string | null;
};

/** A receipt that was read: what became of it first, then the total, its payment and the items. */
export function ReceiptScanResult({ scan, onChanged, fallback }: ReceiptScanResultProps) {
  const { receipt } = scan;
  const money = (value: number) => formatReceiptAmount(value, receipt.currency);
  const items = mergeSameItems(receipt.items);

  return (
    <div className="flex flex-col gap-3.5 text-[13px] text-[var(--text)]">
      <ReceiptStatus scan={scan} />

      <div className="flex flex-wrap items-center gap-4">
        <ReceiptPhotos urls={receiptPhotoUrls(scan)} fallback={fallback} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold wrap-break-word">
            {receipt.shop ?? receipt.company ?? 'Unknown shop'}
          </div>
          <div className="text-[28px] leading-tight font-bold tracking-[-0.03em] tabular-nums">
            {receipt.total === null ? '—' : money(receipt.total)}
          </div>
          <div className="text-xs text-[var(--muted)]">
            {[receipt.date, receipt.time].filter(Boolean).join(' · ') || 'No date'}
          </div>
          {scan.source === 'qr' ? (
            <div className="flex items-center gap-1 text-xs text-[var(--green)]">
              <CheckOutlineIcon className="size-3" />
              Confirmed by the tax service
            </div>
          ) : (
            <div className="text-xs text-[var(--muted)]">Read from the photo</div>
          )}
        </div>
      </div>

      <ReceiptCheck scan={scan} onChanged={onChanged} />
      <ReceiptPayment scan={scan} onChanged={onChanged} />

      {items.length > 0 && (
        <section aria-label="Items">
          <h3 className="text-xs font-semibold text-[var(--muted)]">
            {items.length === 1 ? '1 item' : `${items.length} items`}
          </h3>
          <div className="divide-y divide-[var(--border)]">
            {items.map((item, i) => (
              <div key={i} className="flex items-start gap-3 py-2">
                <div className="min-w-0 flex-1 wrap-break-word">
                  {item.name ?? 'Unnamed item'}
                  {item.qty !== null && item.qty !== 1 && (
                    <span className="text-[var(--muted)]"> × {[item.qty, item.unit].filter(Boolean).join(' ')}</span>
                  )}
                </div>
                {item.total !== null && (
                  <div className="shrink-0 tabular-nums">{money(item.total - (item.discount ?? 0))}</div>
                )}
              </div>
            ))}
            {receipt.discount !== null && (
              <div className="flex justify-between py-2 text-[var(--muted)]">
                <span>Discount</span>
                <span className="tabular-nums">{money(-receipt.discount)}</span>
              </div>
            )}
            {receipt.extra_charge !== null && (
              <div className="flex justify-between py-2 text-[var(--muted)]">
                <span>Extra charge</span>
                <span className="tabular-nums">{money(receipt.extra_charge)}</span>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
