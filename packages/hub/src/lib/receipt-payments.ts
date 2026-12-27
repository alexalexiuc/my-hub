import 'server-only';
import { ReceiptScanStatuses } from '@my-hub/shared/constants';
import { returnPaymentToCheck, settleCheckedPayment, syncReceipts, takePaymentsToCheck } from '@my-hub/shared/services';
import { logger } from '@my-hub/shared/utils';
import { toReceiptInput } from '@/app/finances/receipts/receipt-input.utils';
import type { ReceiptScan } from '@/app/finances/receipts/receipt-scan.schema';
import { askAboutPayment, canScanReceipts, getReceiptScan } from './receipt-scan';

const CHECK_MS = 3000;
const GIVE_UP_MS = 5 * 60_000;

/**
 * Stores the finished scans, matches the new ones to payments and adds each one's payment. If that fails, the scans are
 * still returned: seeing the receipts matters more.
 */
export async function withPayments<T extends ReceiptScan>(userId: string, scans: T[]): Promise<T[]> {
  try {
    const receipts = scans.flatMap(scan => (scan.status === ReceiptScanStatuses.Done ? [toReceiptInput(scan)] : []));
    const states = await syncReceipts(userId, receipts);
    return scans.map(scan =>
      scan.status === ReceiptScanStatuses.Done ? { ...scan, payment: null, ...states.get(scan.id) } : scan,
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
      await settleChecks(userId);
      return;
    }
  } catch (err) {
    logger.error('Waiting for a receipt to be read failed:', err);
  }
}

/**
 * Settles the user's payments labelled "check" whose receipt has items. Runs in the background, after a receipt was
 * read or a bank payment was added; each receipt is asked about once, and whatever stays unclear keeps its label.
 */
export async function settleChecks(userId: string): Promise<void> {
  try {
    if (!(await canScanReceipts(userId))) return;
    for (const question of await takePaymentsToCheck(userId)) {
      try {
        const reply = await askAboutPayment(userId, question);
        if (!reply.ok) throw new Error(reply.error);
        await settleCheckedPayment(userId, question, reply.data);
      } catch (err) {
        logger.error(`Settling the payment of receipt ${question.receiptId} failed:`, err);
        await returnPaymentToCheck(question.receiptId);
      }
    }
  } catch (err) {
    logger.error('Settling payments to check failed:', err);
  }
}
