import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { apiFetch } from '@/lib/utils';
import { ReceiptHistory } from './ReceiptHistory';
import { RECEIPT_SCANNED_EVENT } from './receiptScanEvents';

vi.mock('@/lib/utils', async original => ({ ...(await original<typeof import('@/lib/utils')>()), apiFetch: vi.fn() }));

const at = (n: number) => `2026-12-20T09:00:0${n}.000Z`;
const reading = (n: number) => ({ id: `r${n}`, status: 'reading', photos: 1, scannedAt: at(n) });
const done = (n: number, shop: string) => ({
  ...reading(n),
  status: 'done',
  source: 'qr',
  needsReview: false,
  reasons: [],
  receipt: {
    shop,
    company: null,
    date: null,
    time: null,
    items: [],
    discount: null,
    extra_charge: null,
    total: 5,
    currency: 'MDL',
  },
});
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const pages = (...list: object[]) => list.forEach(page => vi.mocked(apiFetch).mockResolvedValueOnce(page));

describe('ReceiptHistory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(apiFetch).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the ones being read on top and updates them by itself', async () => {
    pages(
      { scans: [reading(2), done(1, 'Linella')], more: false },
      { scans: [done(2, 'Nr1'), done(1, 'Linella')], more: false },
    );
    render(<ReceiptHistory />);
    await tick();
    expect(within(screen.getByRole('region', { name: 'Being read' })).getAllByRole('button')).toHaveLength(1);
    await tick(5000);
    expect(screen.queryByRole('region', { name: 'Being read' })).toBeNull();
    expect(screen.getByText('Nr1')).toBeTruthy();
    await tick(20_000);
    expect(apiFetch).toHaveBeenCalledTimes(2); // nothing left to wait for
  });

  it('loads older receipts and keeps them when a new one is scanned', async () => {
    pages(
      { scans: [done(3, 'C'), done(2, 'B')], more: true },
      { scans: [done(1, 'A')], more: false },
      { scans: [done(4, 'D'), done(3, 'C')], more: true },
    );
    render(<ReceiptHistory />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await tick();
    expect(vi.mocked(apiFetch).mock.calls[1]?.[1]).toMatchObject({ query: { before: at(2) } });
    window.dispatchEvent(new Event(RECEIPT_SCANNED_EVENT));
    await tick();
    expect(screen.getAllByText(/^[A-D]$/).map(node => node.textContent)).toEqual(['D', 'C', 'B', 'A']);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows only what fits a filter, page by page, and ignores a late answer for the old one', async () => {
    let answerLate: (page: object) => void = () => {};
    pages({ scans: [done(3, 'C')], more: true });
    const { rerender } = render(<ReceiptHistory />);
    await tick();
    vi.mocked(apiFetch).mockReturnValueOnce(new Promise(resolve => (answerLate = resolve)));
    const unpaid = { state: 'unpaid' } as const;
    rerender(<ReceiptHistory filter={unpaid} />);
    pages({ scans: [done(2, 'B')], more: true, next: 20 }, { scans: [done(1, 'A')], more: false, next: 21 });
    const search = { search: 'x' };
    rerender(<ReceiptHistory filter={search} />);
    await tick();
    answerLate({ scans: [done(4, 'D')], more: false, next: 1 });
    await tick();
    expect(screen.getAllByText(/^[A-D]$/).map(node => node.textContent)).toEqual(['B']);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await tick();
    expect(vi.mocked(apiFetch).mock.calls.map(call => call[1]?.query)).toEqual([
      {},
      unpaid,
      search,
      { search: 'x', offset: 20 },
    ]);
    expect(screen.getAllByText(/^[A-D]$/).map(node => node.textContent)).toEqual(['B', 'A']);
  });

  it('says when nothing fits the filter', async () => {
    pages({ scans: [], more: false, next: 0 });
    const filter = { search: 'x' };
    render(<ReceiptHistory filter={filter} />);
    await tick();
    expect(screen.getByText('No receipts match these filters.')).toBeTruthy();
  });

  it('opens a receipt', async () => {
    pages({ scans: [done(1, 'Linella')], more: false });
    render(<ReceiptHistory />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: /Linella/ }));
    expect(within(screen.getByRole('dialog')).getByAltText('Your receipt')).toBeTruthy();
  });

  it('retakes an older receipt and shows it as being read until it is done', async () => {
    pages(
      { scans: [done(3, 'C')], more: true },
      { scans: [{ ...reading(1), status: 'failed' }], more: false },
      { id: 'r1' },
      { scans: [done(3, 'C')], more: true },
      { scans: [done(3, 'C')], more: true },
      done(1, 'New photo'),
    );
    render(<ReceiptHistory />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await tick();
    fireEvent.click(screen.getByRole('button', { name: /Could not be read/ }));
    expect(screen.getByRole('button', { name: 'Retake photo' })).toBeTruthy();
    const photo = new File(['x'], 'r.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Take a new photo of the receipt'), { target: { files: [photo] } });
    await tick();
    expect(vi.mocked(apiFetch).mock.calls[2]?.[0]).toBe('/api/finances/receipts/r1/retake');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Being read' })).getAllByText('Reading…')).toHaveLength(1);
    await tick(5000);
    expect(screen.queryByRole('region', { name: 'Being read' })).toBeNull();
    expect(screen.getByText('New photo')).toBeTruthy();
  });

  it('discards a receipt after asking, and a late answer does not bring it back', async () => {
    const paid = { ...done(2, 'Bad'), paymentAdded: true, payment: { id: 1, date: '2026-12-20', amount: 5, currency: 'MDL', name: 'Bad' } }; // prettier-ignore
    pages({ scans: [paid, done(1, 'Linella')], more: false });
    render(<ReceiptHistory />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: /Bad/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard scan' }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/payment made from it is deleted too/)).toBeTruthy();
    pages({}, { scans: [paid, done(1, 'Linella')], more: false });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await tick();
    expect(vi.mocked(apiFetch).mock.calls[1]).toEqual(['/api/finances/receipts/r2', { method: 'DELETE' }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    window.dispatchEvent(new Event(RECEIPT_SCANNED_EVENT));
    await tick();
    expect(screen.queryByText('Bad')).toBeNull();
    expect(screen.getByText('Linella')).toBeTruthy();
  });

  it('marks a doubtful receipt as checked', async () => {
    pages({ scans: [{ ...done(1, 'Linella'), needsReview: true, reasons: ['odd'] }], more: false }, done(1, 'Linella'));
    render(<ReceiptHistory />);
    await tick();
    fireEvent.click(screen.getByRole('button', { name: /Worth a look/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    await tick();
    expect(vi.mocked(apiFetch).mock.calls[1]?.[0]).toBe('/api/finances/receipts/r1/checked');
    expect(screen.queryByText('Please check')).toBeNull();
    expect(screen.queryByText(/Worth a look/)).toBeNull();
  });

  it('says when the list could not be loaded', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new Error('down'));
    render(<ReceiptHistory />);
    await tick();
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
  });
});
