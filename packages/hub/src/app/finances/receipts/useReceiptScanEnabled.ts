import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/utils';

/** Whether the user may scan receipts; null until known. */
export function useReceiptScanEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    apiFetch<{ enabled: boolean }>('/api/finances/receipts', { silentToast: true })
      .then(res => setEnabled(res.enabled))
      .catch(() => setEnabled(false));
  }, []);

  return enabled;
}
