import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { mergeScans } from './receipt-scan.utils';
import { RECEIPT_DISCARDED_EVENT, RECEIPT_SCANNED_EVENT } from './receiptScanEvents';
import type { ReceiptQuery } from './receipt-filter.utils';
import type { FinishedReceiptScan, ReceiptScan, RecentReceiptScan, RecentReceiptScans } from './receipt-scan.schema';

const REFRESH_MS = 5000;
const URL = '/api/finances/receipts/recent';

const NO_FILTER: ReceiptQuery = {};

/**
 * The user's scans, newest first, or only the ones that fit `filter` (keep the same object while it is the same).
 * Refreshes itself after a new scan and while one is still being read.
 */
export function useReceiptScans(filter: ReceiptQuery = NO_FILTER) {
  const [loaded, setScans] = useState<RecentReceiptScan[] | null>(null);
  // Kept apart from the list, so an answer that was already on its way can't bring one back.
  const [discarded, setDiscarded] = useState<ReadonlySet<string>>(new Set());
  const scans = useMemo(() => loaded?.filter(({ id }) => !discarded.has(id)) ?? null, [loaded, discarded]);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadedOlder = useRef(false);
  const next = useRef<number | undefined>(undefined);
  const shown = useRef(scans);
  shown.current = scans;
  // An answer for another filter than the current one comes too late.
  const current = useRef(filter);
  current.current = filter;
  const loadedFor = useRef(filter);

  const refresh = useCallback(async () => {
    const isLate = () => current.current !== filter;
    const isNew = () => loadedFor.current !== filter;
    try {
      const res = await apiFetch<RecentReceiptScans>(URL, { query: filter, silentToast: true });
      if (isLate()) return;
      // An older receipt whose photo was retaken is being read too, but is not on the first page.
      const older = (isNew() ? [] : (shown.current ?? [])).filter(
        scan => scan.status === ReceiptScanStatuses.Reading && !res.scans.some(({ id }) => id === scan.id),
      );
      const reread = await Promise.all(
        older.map(async ({ id, scannedAt }) => ({
          ...(await apiFetch<ReceiptScan>(`/api/finances/receipts/${id}`, { silentToast: true })),
          scannedAt,
        })),
      );
      if (isLate()) return;
      const changed = isNew();
      loadedFor.current = filter;
      if (changed) loadedOlder.current = false;
      setScans(old => mergeScans(changed ? [] : (old ?? []), [...res.scans, ...reread]));
      // Once older pages are shown, only the last of them knows whether there are more.
      if (!loadedOlder.current) {
        setMore(res.more);
        next.current = res.next;
      }
      setFailed(false);
    } catch {
      if (isLate()) return;
      if (isNew()) setScans(null); // they are for another filter
      setFailed(true);
    }
  }, [filter]);

  useEffect(() => {
    void refresh();
    window.addEventListener(RECEIPT_SCANNED_EVENT, refresh);
    return () => window.removeEventListener(RECEIPT_SCANNED_EVENT, refresh);
  }, [refresh]);

  useEffect(() => {
    const drop = (event: Event) => {
      const { detail: id } = event as CustomEvent<string>;
      setDiscarded(old => new Set(old).add(id));
      // The filtered pages after it move up by one.
      if (next.current && shown.current?.some(scan => scan.id === id)) next.current -= 1;
    };
    window.addEventListener(RECEIPT_DISCARDED_EVENT, drop);
    return () => window.removeEventListener(RECEIPT_DISCARDED_EVENT, drop);
  }, []);

  const reading = scans?.some(scan => scan.status === ReceiptScanStatuses.Reading) ?? false;
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reading, refresh]);

  const before = scans?.at(-1)?.scannedAt;
  const loadMore = useCallback(async () => {
    if (!before || loadedFor.current !== filter) return;
    setLoadingMore(true);
    try {
      const res = await apiFetch<RecentReceiptScans>(URL, {
        query: next.current === undefined ? { before } : { ...filter, offset: next.current },
      });
      if (current.current !== filter) return;
      next.current = res.next;
      loadedOlder.current = true;
      setScans(old => mergeScans(old ?? [], res.scans));
      setMore(res.more);
    } catch {
      // apiFetch has shown the error; the button stays for another try.
    } finally {
      setLoadingMore(false);
    }
  }, [before, filter]);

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
