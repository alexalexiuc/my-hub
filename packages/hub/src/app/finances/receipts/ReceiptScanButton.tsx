'use client';

import { useState } from 'react';
import { Button } from '@/components';
import { ReceiptOutlineIcon } from '@/components/icons';
import { ReceiptScanModal } from './ReceiptScanModal';
import { useReceiptScanEnabled } from './useReceiptScanEnabled';

/** Shown only to users allowed to scan; everyone else sees nothing. */
export function ReceiptScanButton() {
  const enabled = useReceiptScanEnabled();
  const [open, setOpen] = useState(false);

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
