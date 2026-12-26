// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { findUserById } from '@my-hub/shared/services';
import {
  addReceiptPart,
  canScanReceipts,
  getReceiptPhoto,
  getReceiptScan,
  getRecentReceiptScans,
  startReceiptScan,
} from './receipt-scan';

vi.mock('server-only', () => ({}));
vi.mock('@my-hub/shared/services', () => ({ findUserById: vi.fn() }));

const ID = '11111111-1111-4111-8111-111111111111';
const allowed = (receiptScanEnabled: boolean) =>
  vi.mocked(findUserById).mockResolvedValue({ receiptScanEnabled } as Awaited<ReturnType<typeof findUserById>>);

describe('receipt reader client', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'receipt-scan-'));
  // Windows can't listen on a socket file; a named pipe is its equivalent.
  const socket = process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(dir)}` : path.join(dir, 'scan.sock');
  let server: Server;
  let answer: { status: number; body: string };
  let seen: { method?: string; url?: string; user?: unknown; body: string };

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += String(chunk);
      seen = { method: req.method, url: req.url, user: req.headers['x-user-id'], body };
      res.writeHead(answer.status).end(answer.body);
    });
    await new Promise<void>(resolve => server.listen(socket, resolve));
  });
  afterAll(async () => {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  beforeEach(() => vi.stubEnv('RECEIPT_SCAN_SOCKET', socket));

  it('allows scanning only with the flag on and the reader present', async () => {
    allowed(true);
    expect(await canScanReceipts('u')).toBe(true);
    allowed(false);
    expect(await canScanReceipts('u')).toBe(false);
    allowed(true);
    vi.stubEnv('RECEIPT_SCAN_SOCKET', path.join(dir, 'missing.sock'));
    expect(await canScanReceipts('u')).toBe(false);
  });

  it('sends the photo as the signed-in user', async () => {
    answer = { status: 201, body: JSON.stringify({ id: ID }) };
    expect(await startReceiptScan('u', Buffer.from('photo'))).toEqual({ ok: true, data: { id: ID } });
    expect(seen).toEqual({ method: 'POST', url: '/scans', user: 'u', body: 'photo' });
  });

  it('sends another part of a long receipt', async () => {
    answer = { status: 201, body: JSON.stringify({ id: ID }) };
    expect(await addReceiptPart('u', ID, Buffer.from('bottom'))).toEqual({ ok: true, data: { id: ID } });
    expect(seen).toEqual({ method: 'POST', url: `/scans/${ID}/parts`, user: 'u', body: 'bottom' });
  });

  it('passes on the reader’s own errors', async () => {
    answer = { status: 429, body: JSON.stringify({ error: 'At most 50 receipts a day.' }) };
    expect(await startReceiptScan('u', Buffer.from('x'))).toEqual({
      ok: false,
      status: 429,
      error: 'At most 50 receipts a day.',
    });
  });

  it('returns the photo as it is', async () => {
    answer = { status: 200, body: 'jpeg bytes' };
    expect(await getReceiptPhoto('u', ID, 2)).toEqual({ ok: true, data: Buffer.from('jpeg bytes') });
    expect(seen.url).toBe(`/scans/${ID}/photo/2`);
  });

  it('lists the latest scans', async () => {
    const scan = { id: ID, status: 'reading', photos: 1, scannedAt: '2026-12-20T09:02:00.000Z' };
    answer = { status: 200, body: JSON.stringify({ more: true, scans: [scan] }) };
    expect(await getRecentReceiptScans('u')).toEqual({ ok: true, data: { more: true, scans: [scan] } });
    expect(seen.url).toBe('/scans');
    await getRecentReceiptScans('u', scan.scannedAt);
    expect(seen.url).toBe('/scans?before=2026-12-20T09%3A02%3A00.000Z');
  });

  it('rejects an answer it does not understand', async () => {
    answer = { status: 200, body: JSON.stringify({ id: ID, status: 'done' }) };
    await expect(getReceiptScan('u', ID)).rejects.toThrow();
    answer = { status: 502, body: '<html>' };
    await expect(getReceiptScan('u', ID)).rejects.toThrow();
  });
});
