import 'server-only';
import { existsSync } from 'node:fs';
import { request } from 'node:http';
import { z } from 'zod';
import { hubEnvConfig } from '@/config/env';
import {
  findReceipts,
  findUserById,
  type CheckAnswer,
  type CheckQuestion,
  type ReceiptFilters,
} from '@my-hub/shared/services';
import type { User } from '@my-hub/shared/types';
import {
  receiptScanSchema,
  recentReceiptScansSchema,
  type ReceiptScan,
  type RecentReceiptScans,
} from '@/app/finances/receipts/receipt-scan.schema';

const TIMEOUT_MS = 30_000;

export type ScanReply<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/** Whether this user may scan receipts: allowed in the database, and the receipt reader is there. */
export function mayScanReceipts(user: Pick<User, 'receiptScanEnabled'> | null | undefined): boolean {
  return user?.receiptScanEnabled === true && existsSync(hubEnvConfig.RECEIPT_SCAN_SOCKET);
}

/** The same, read from the database now: `getAuthUser` may be a minute old. */
export async function canScanReceipts(userId: string): Promise<boolean> {
  return mayScanReceipts(await findUserById(userId));
}

const toJson = (answer: Buffer): unknown => JSON.parse(answer.toString('utf8'));

/**
 * One call to the receipt reader; `parse` turns a successful answer into the result. The reader trusts the Hub for who
 * the user is, so `userId` must come from the session.
 */
function callReader<T>(
  parse: (answer: Buffer) => T,
  userId: string,
  method: string,
  path: string,
  body?: Buffer,
  timeoutMs = TIMEOUT_MS,
) {
  return new Promise<ScanReply<T>>((resolve, reject) => {
    const req = request(
      {
        socketPath: hubEnvConfig.RECEIPT_SCAN_SOCKET,
        method,
        path,
        headers: { 'x-user-id': userId, 'content-length': body?.length ?? 0 },
        signal: AbortSignal.timeout(timeoutMs),
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          try {
            const answer = Buffer.concat(chunks);
            const status = res.statusCode ?? 500;
            if (status < 300) return resolve({ ok: true, data: parse(answer) });
            const { error } = z.object({ error: z.string() }).parse(toJson(answer));
            resolve({ ok: false, status, error });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** Sends a photo to be stored and read; the result is fetched later by the returned id. */
export function startReceiptScan(userId: string, photo: Buffer): Promise<ScanReply<{ id: string }>> {
  return callReader(answer => z.object({ id: z.uuid() }).parse(toJson(answer)), userId, 'POST', '/scans', photo);
}

/** Adds another photo to a scan of a long receipt, which is then read again. */
export function addReceiptPart(userId: string, id: string, photo: Buffer): Promise<ScanReply<{ id: string }>> {
  const parse = (answer: Buffer) => z.object({ id: z.uuid() }).parse(toJson(answer));
  return callReader(parse, userId, 'POST', `/scans/${id}/parts`, photo);
}

/** Replaces the photo(s) of a scan with a better one, which is then read. */
export function retakeReceipt(userId: string, id: string, photo: Buffer): Promise<ScanReply<{ id: string }>> {
  const parse = (answer: Buffer) => z.object({ id: z.uuid() }).parse(toJson(answer));
  return callReader(parse, userId, 'POST', `/scans/${id}/retake`, photo);
}

/** A scan's state and, once read, what is on the receipt. Only the user who sent it can get it. */
export function getReceiptScan(userId: string, id: string): Promise<ScanReply<ReceiptScan>> {
  return callReader(answer => receiptScanSchema.parse(toJson(answer)), userId, 'GET', `/scans/${id}`);
}

/** Marks a doubtful receipt as checked by the user. */
export function confirmReceipt(userId: string, id: string): Promise<ScanReply<ReceiptScan>> {
  return callReader(answer => receiptScanSchema.parse(toJson(answer)), userId, 'POST', `/scans/${id}/checked`);
}

/** Deletes a scan with its photos. Returns every id it had: the same photo sent twice is one receipt with two. */
export function discardReceiptScan(userId: string, id: string): Promise<ScanReply<{ ids: string[] }>> {
  const parse = (answer: Buffer) => z.object({ ids: z.array(z.uuid()) }).parse(toJson(answer));
  return callReader(parse, userId, 'DELETE', `/scans/${id}`);
}

/** One page of the user's scans, newest first; `before` is the `scannedAt` of the last one already shown. */
export function getRecentReceiptScans(userId: string, before?: string): Promise<ScanReply<RecentReceiptScans>> {
  const path = before ? `/scans?${new URLSearchParams({ before })}` : '/scans';
  return callReader(answer => recentReceiptScansSchema.parse(toJson(answer)), userId, 'GET', path);
}

/** One page of the user's read receipts that fit the filters: Finances knows which ones, the reader what is on them. */
export async function findReceiptScans(
  userId: string,
  filters: ReceiptFilters,
  offset?: number,
): Promise<RecentReceiptScans> {
  const { receipts, more } = await findReceipts(userId, filters, offset);
  const scans = await Promise.all(
    receipts.map(async ({ id, createdAt }) => {
      const reply = await getReceiptScan(userId, id);
      return reply.ok ? [{ ...reply.data, scannedAt: createdAt.toISOString() }] : [];
    }),
  );
  return { scans: scans.flat(), more, next: (offset ?? 0) + receipts.length };
}

/** A small picture of the receipt for lists (JPEG). */
export function getReceiptThumb(userId: string, id: string): Promise<ScanReply<Buffer>> {
  return callReader(answer => answer, userId, 'GET', `/scans/${id}/thumb`);
}

/** One of a scan's photos, counted from 1, for viewing (JPEG): straightened and trimmed to the paper when it was found. */
export function getReceiptPhoto(userId: string, id: string, n: number): Promise<ScanReply<Buffer>> {
  return callReader(answer => answer, userId, 'GET', `/scans/${id}/photo/${n}`);
}

/** What a bought list of items says about its payment. Answers are positions in the lists that were sent. */
const settleSchema = z.object({ category: z.number().int().nullable(), payee: z.number().int().nullable() });

/** Asks which category (and payee) a payment has, from the items on its receipt. The model can only pick from the lists. */
export async function askAboutPayment(userId: string, question: CheckQuestion): Promise<ScanReply<CheckAnswer>> {
  const { shop, company, merchant, items, category, categories, payees } = question;
  const body = {
    shop,
    company,
    merchant,
    items: items.map(({ name, totalPrice }) => ({ name, total: totalPrice ?? null })),
    category,
    categories: categories.map(c => c.name),
    payees: payees.map(p => p.name),
  };
  const parse = (answer: Buffer) => {
    const picked = settleSchema.parse(toJson(answer));
    return {
      categoryId: categories[picked.category ?? -1]?.id ?? null,
      payeeId: payees[picked.payee ?? -1]?.id ?? null,
    };
  };
  return callReader(parse, userId, 'POST', '/settle', Buffer.from(JSON.stringify(body)), 2 * 60_000);
}
