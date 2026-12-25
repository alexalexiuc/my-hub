import 'server-only';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { syncReceipts } from '@my-hub/shared/services';
import { logger } from '@my-hub/shared/utils';
import { toReceiptInput } from '@/app/finances/receipts/receipt-input.utils';
import type { ReceiptScan } from '@/app/finances/receipts/receipt-scan.schema';
import { getReceiptScan } from './receipt-scan';

const CHECK_MS = 3000;
const GIVE_UP_MS = 5 * 60_000;

/**
 * Stores the finished scans, matches the new ones to payments and adds each one's payment. If that fails, the scans are
 * still returned: seeing the receipts matters more.
 */
export async function withPayments<T extends ReceiptScan>(userId: string, scans: T[]): Promise<T[]> {
  try {
    const receipts = scans.flatMap(scan => (scan.status === ReceiptScanStatuses.Done ? [toReceiptInput(scan)] : []));
    const payments = await syncReceipts(userId, receipts);
    return scans.map(scan =>
      scan.status === ReceiptScanStatuses.Done ? { ...scan, payment: payments.get(scan.id) ?? null } : scan,
    );
  } catch (err) {
    logger.error('Matching receipts to payments failed:', err);
    return scans;
  }
}

/**
 * Waits until a scan is read and matches it, so it also happens when the user has left. If the Hub restarts meanwhile,
 * the receipt is matched the next time the user sees it in a list.
 */
export async function matchWhenRead(userId: string, scanId: string): Promise<void> {
  try {
    for (const end = Date.now() + GIVE_UP_MS; Date.now() < end;) {
      await new Promise(resolve => setTimeout(resolve, CHECK_MS));
      const reply = await getReceiptScan(userId, scanId);
      if (!reply.ok) return;
      if (reply.data.status === ReceiptScanStatuses.Reading) continue;
      await withPayments(userId, [reply.data]);
      return;
    }
  } catch (err) {
    logger.error('Waiting for a receipt to be read failed:', err);
  }
}
