'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { Button } from '@/components';
import { ReceiptOutlineIcon } from '@/components/icons';
import { ReceiptScanModal } from './ReceiptScanModal';

/** Shown only to users allowed to scan; everyone else sees nothing. */
export function ReceiptScanButton() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    apiFetch<{ enabled: boolean }>('/api/finances/receipts', { silentToast: true })
      .then(res => setEnabled(res.enabled))
      .catch(() => setEnabled(false));
  }, []);

  if (!enabled) return null;

  return (
    <>
      <Button variant="neutral" size="sm" onClick={() => setOpen(true)} className="flex items-center gap-1.5">
        <ReceiptOutlineIcon />
        Scan receipt
      </Button>
      {open && <ReceiptScanModal onClose={() => setOpen(false)} />}
    </>
  );
}
