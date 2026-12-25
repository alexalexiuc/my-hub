'use client';

import { createContext, useContext } from 'react';

const ReceiptScanContext = createContext(false);

/** `enabled` is read on the server, so the scan buttons are right from the first paint and don't pop in later. */
export function ReceiptScanAccess({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <ReceiptScanContext value={enabled}>{children}</ReceiptScanContext>;
}

/** Whether the user may scan receipts. */
export const useReceiptScanEnabled = () => useContext(ReceiptScanContext);
