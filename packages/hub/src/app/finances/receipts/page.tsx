'use client';

import { useMemo, useRef, useState } from 'react';
import { useDebounce } from '@/hooks/useDebounce';
import { ReceiptFilters } from './ReceiptFilters';
import { ReceiptHistory } from './ReceiptHistory';
import { useReceiptScanEnabled } from './ReceiptScanAccess';
import { NO_RECEIPT_FILTER, toReceiptQuery, type ReceiptFilter } from './receipt-filter.utils';

export default function ReceiptsPage() {
  const enabled = useReceiptScanEnabled();
  const [filter, setFilter] = useState(NO_RECEIPT_FILTER);
  const { state, period } = filter;
  const search = useDebounce(filter.search, 300);
  const query = useMemo(() => toReceiptQuery({ search, state, period }), [search, state, period]);
  const topRef = useRef<HTMLDivElement>(null);

  function changeFilter(changed: ReceiptFilter) {
    setFilter(changed);
    // The new results start at the top.
    topRef.current?.scrollIntoView();
  }

  return (
    <div ref={topRef} className="flex scroll-mt-5 flex-col gap-[14px]">
      {/* `-top-5` takes back the layout's top padding, or the list would show above it. */}
      <div className="sticky -top-5 z-10 -mt-2 mx-[calc(-1*var(--page-gutter,1.75rem))] flex flex-col gap-2.5 border-b border-[var(--border)] bg-[var(--bg)] px-[var(--page-gutter,1.75rem)] pt-2 pb-3">
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">Receipts</h1>
        {enabled && <ReceiptFilters filter={filter} onChange={changeFilter} />}
      </div>
      {enabled ? (
        <ReceiptHistory filter={query} />
      ) : (
        <div className="text-[13px] text-[var(--muted)]">Receipt scanning is not available for your account.</div>
      )}
    </div>
  );
}
