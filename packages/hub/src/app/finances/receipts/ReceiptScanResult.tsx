import { formatReceiptAmount } from './receipt-scan.utils';
import type { FinishedReceiptScan } from './receipt-scan.schema';

type ReceiptScanResultProps = { scan: FinishedReceiptScan };

export function ReceiptScanResult({ scan }: ReceiptScanResultProps) {
  const { receipt } = scan;
  const money = (value: number) => formatReceiptAmount(value, receipt.currency);

  return (
    <div className="flex flex-col gap-3 text-[13px] text-[var(--text)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-semibold wrap-break-word">
            {receipt.shop ?? receipt.company ?? 'Unknown shop'}
          </div>
          <div className="text-[var(--muted)]">
            {[receipt.date, receipt.time].filter(Boolean).join(' · ') || 'No date'}
          </div>
        </div>
        <div className="shrink-0 text-base font-semibold tabular-nums">
          {receipt.total === null ? '—' : money(receipt.total)}
        </div>
      </div>

      <div className="text-xs text-[var(--muted)]">
        {scan.source === 'qr' ? 'Numbers confirmed by the tax service' : 'Read from the photo'}
      </div>

      {scan.needsReview && (
        <div className="rounded-[10px] border border-[var(--amber)] px-3 py-2">
          <div className="font-semibold">Please check</div>
          {scan.reasons.map(reason => (
            <div key={reason} className="text-[var(--muted)]">
              {reason}
            </div>
          ))}
        </div>
      )}

      {receipt.items.length > 0 && (
        <div className="divide-y divide-[var(--border)] rounded-[10px] border border-[var(--border)] bg-[var(--card2)] px-3">
          {receipt.items.map((item, i) => (
            <div key={i} className="flex items-start gap-3 py-1.5">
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
            <div className="flex justify-between py-1.5 text-[var(--muted)]">
              <span>Discount</span>
              <span className="tabular-nums">{money(-receipt.discount)}</span>
            </div>
          )}
          {receipt.extra_charge !== null && (
            <div className="flex justify-between py-1.5 text-[var(--muted)]">
              <span>Extra charge</span>
              <span className="tabular-nums">{money(receipt.extra_charge)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
