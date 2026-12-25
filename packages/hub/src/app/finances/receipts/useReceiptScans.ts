import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { mergeScans } from './receipt-scan.utils';
import { RECEIPT_SCANNED_EVENT } from './receiptScanEvents';
import type { FinishedReceiptScan, ReceiptScan, RecentReceiptScan, RecentReceiptScans } from './receipt-scan.schema';

const REFRESH_MS = 5000;
const URL = '/api/finances/receipts/recent';

/** The user's scans, newest first. Refreshes itself after a new scan and while one is still being read. */
export function useReceiptScans() {
  const [scans, setScans] = useState<RecentReceiptScan[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadedOlder = useRef(false);
  const shown = useRef(scans);
  shown.current = scans;

  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch<RecentReceiptScans>(URL, { silentToast: true });
      // An older receipt whose photo was retaken is being read too, but is not on the first page.
      const older = (shown.current ?? []).filter(
        scan => scan.status === ReceiptScanStatuses.Reading && !res.scans.some(({ id }) => id === scan.id),
      );
      const reread = await Promise.all(
        older.map(async ({ id, scannedAt }) => ({
          ...(await apiFetch<ReceiptScan>(`/api/finances/receipts/${id}`, { silentToast: true })),
          scannedAt,
        })),
      );
      setScans(old => mergeScans(old ?? [], [...res.scans, ...reread]));
      // Once older pages are shown, only the last of them knows whether there are more.
      if (!loadedOlder.current) setMore(res.more);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener(RECEIPT_SCANNED_EVENT, refresh);
    return () => window.removeEventListener(RECEIPT_SCANNED_EVENT, refresh);
  }, [refresh]);

  const reading = scans?.some(scan => scan.status === ReceiptScanStatuses.Reading) ?? false;
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reading, refresh]);

  const before = scans?.at(-1)?.scannedAt;
  const loadMore = useCallback(async () => {
    if (!before) return;
    setLoadingMore(true);
    try {
      const res = await apiFetch<RecentReceiptScans>(URL, { query: { before } });
      loadedOlder.current = true;
      setScans(old => mergeScans(old ?? [], res.scans));
      setMore(res.more);
    } catch {
      // apiFetch has shown the error; the button stays for another try.
    } finally {
      setLoadingMore(false);
    }
  }, [before]);

  /** Shows a change the user made to one scan. */
  const update = useCallback(
    (changed: FinishedReceiptScan) =>
      setScans(
        old => old?.map(scan => (scan.id === changed.id ? { ...changed, scannedAt: scan.scannedAt } : scan)) ?? old,
      ),
    [],
  );

  /** Shows a scan as being read again, which also keeps the list refreshing until it is done. */
  const showReading = useCallback(
    (id: string) =>
      setScans(
        old =>
          old?.map(scan =>
            scan.id === id ? { id, photos: 1, status: ReceiptScanStatuses.Reading, scannedAt: scan.scannedAt } : scan,
          ) ?? old,
      ),
    [],
  );

  return { scans, more, failed, loadingMore, loadMore, update, showReading };
}
