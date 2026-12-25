import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/utils';
import { ReceiptScanButton } from './ReceiptScanButton';

vi.mock('@/lib/utils', async original => ({ ...(await original<typeof import('@/lib/utils')>()), apiFetch: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ID = '11111111-1111-4111-8111-111111111111';
const DONE = {
  id: ID,
  status: 'done',
  photos: 1,
  source: 'claude',
  needsReview: true,
  reasons: ['items add up to 10.00, total is 11.00'],
  receipt: {
    type: 'receipt',
    shop: 'Linella',
    company: null,
    address: null,
    date: '2026-12-20',
    time: '11:02',
    items: [{ name: 'Lapte', qty: 2, unit: null, unit_price: 5, total: 10, discount: null }],
    discount: null,
    extra_charge: null,
    total: 11,
    currency: 'MDL',
    payment_method: 'card',
  },
};

/** Answers the calls the feature makes: allowed, upload, then the scan states in order. */
function answer(enabled: boolean, states: object[] = [], recent: object[] = []) {
  vi.mocked(apiFetch).mockImplementation(async (url, options) => {
    if (options?.method === 'POST') return { id: ID };
    if (url === '/api/finances/receipts') return { enabled };
    if (url === '/api/finances/receipts/recent') return { scans: recent, more: false };
    return states.length > 1 ? states.shift() : states[0];
  });
}
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function scan() {
  render(<ReceiptScanButton />);
  await tick();
  fireEvent.click(screen.getByRole('button', { name: 'Scan receipt' }));
  const photo = new File(['x'], 'r.jpg', { type: 'image/jpeg' });
  fireEvent.change(screen.getByLabelText('Take a photo of the receipt'), { target: { files: [photo] } });
  await tick();
}

describe('ReceiptScanButton', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:receipt');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.useRealTimers());

  it('is not shown to users who may not scan', async () => {
    answer(false);
    render(<ReceiptScanButton />);
    await tick();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('waits for the reading, then shows the items and what to check', async () => {
    answer(true, [{ id: ID, status: 'reading' }, DONE]);
    await scan();
    expect(screen.getByRole('status').textContent).toContain('Reading the receipt');
    await tick(2000);
    expect(screen.queryByText('Linella')).toBeNull();
    await tick(2000);
    expect(screen.getByText('Linella')).toBeTruthy();
    expect(screen.getByAltText('Your receipt').getAttribute('src')).toBe(`/api/finances/receipts/${ID}/photo/1`);
    expect(screen.getByText('Lapte')).toBeTruthy();
    expect(screen.getByText('items add up to 10.00, total is 11.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('lets the user leave while the receipt is read, and says it can be reviewed later', async () => {
    answer(true, [{ id: ID, status: 'reading' }]);
    await scan();
    fireEvent.click(screen.getByRole('button', { name: 'Review later' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(vi.mocked(toast.success).mock.calls[0]?.[0]).toContain('approved by default');
  });

  it('says so when the window was closed and the photo then could not be sent', async () => {
    let fail = (_: Error) => {};
    answer(true);
    const others = vi.mocked(apiFetch).getMockImplementation()!;
    vi.mocked(apiFetch).mockImplementation((url, options) =>
      options?.method === 'POST' ? new Promise((_, reject) => (fail = reject)) : others(url, options),
    );
    await scan();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fail(new Error('No connection'));
    await tick();
    expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toContain('No connection');
  });

  it('lists recent receipts and opens one', async () => {
    const scannedAt = '2026-12-20T09:02:00.000Z';
    const reading = { id: ID.replace(/^1/, '2'), status: 'reading', scannedAt };
    answer(true, [], [reading, { ...DONE, scannedAt }]);
    render(<ReceiptScanButton />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Scan receipt' }));
    await tick();
    expect(screen.getByText('Reading…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Linella/ }));
    expect(screen.getByText('Lapte')).toBeTruthy();
    expect(screen.getByAltText('Your receipt').getAttribute('src')).toBe(`/api/finances/receipts/${ID}/photo/1`);
  });

  it('sends several chosen photos as separate receipts and says which were not sent', async () => {
    answer(true);
    const others = vi.mocked(apiFetch).getMockImplementation()!;
    const posts: string[] = [];
    let failing = false;
    vi.mocked(apiFetch).mockImplementation(async (url, options) => {
      if (options?.method !== 'POST') return others(url, options);
      posts.push(url);
      if (failing && posts.length === 2) throw new Error('No connection');
      return { id: ID };
    });
    render(<ReceiptScanButton />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Scan receipt' }));
    const files = ['a', 'b', 'c'].map(name => new File([name], `${name}.jpg`, { type: 'image/jpeg' }));
    fireEvent.change(screen.getByLabelText('Choose photos of receipts'), { target: { files } });
    await tick();
    expect(posts).toEqual(Array(3).fill('/api/finances/receipts'));
    expect(screen.getByRole('status').textContent).toContain('3 receipts saved');
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();

    failing = true;
    posts.length = 0;
    fireEvent.change(screen.getByLabelText('Choose photos of receipts'), { target: { files } });
    await tick();
    expect(posts).toHaveLength(3);
    expect(screen.getByRole('alert').textContent).toContain('1 of 3 photos were not sent. No connection');
  });

  it('adds another part to a long receipt and reads it again', async () => {
    answer(true, [DONE, { ...DONE, photos: 2 }]);
    await scan();
    await tick(2000);
    const part = new File(['y'], 'bottom.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Take a photo of another part of this receipt'), {
      target: { files: [part] },
    });
    await tick();
    expect(vi.mocked(apiFetch).mock.calls.some(([url]) => url === `/api/finances/receipts/${ID}/parts`)).toBe(true);
    await tick(2000);
    expect(screen.getByAltText('Your receipt, part 2').getAttribute('src')).toBe(
      `/api/finances/receipts/${ID}/photo/2`,
    );
  });

  it.each([true, false])('opens the camera at once only on a touch screen (%s)', async touch => {
    vi.stubGlobal('matchMedia', () => ({ matches: touch, addEventListener() {}, removeEventListener() {} }));
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    answer(true);
    render(<ReceiptScanButton />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Scan receipt' }));
    expect(click).toHaveBeenCalledTimes(touch ? 1 : 0);
    click.mockRestore();
    vi.unstubAllGlobals();
  });

  it('says when the receipt could not be read', async () => {
    answer(true, [{ id: ID, status: 'failed' }]);
    await scan();
    await tick(2000);
    expect(screen.getByRole('alert').textContent).toContain('could not be read');
  });
});
