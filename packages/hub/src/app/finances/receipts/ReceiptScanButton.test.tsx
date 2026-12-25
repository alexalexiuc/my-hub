import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { apiFetch } from '@/lib/utils';
import { ReceiptScanButton } from './ReceiptScanButton';

vi.mock('@/lib/utils', async original => ({ ...(await original<typeof import('@/lib/utils')>()), apiFetch: vi.fn() }));

const ID = '11111111-1111-4111-8111-111111111111';
const DONE = {
  id: ID,
  status: 'done',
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
function answer(enabled: boolean, states: object[] = []) {
  vi.mocked(apiFetch).mockImplementation(async (url, options) => {
    if (options?.method === 'POST') return { id: ID };
    if (url === '/api/finances/receipts') return { enabled };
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
    expect(screen.getByAltText('Your receipt').getAttribute('src')).toBe(`/api/finances/receipts/${ID}/photo`);
    expect(screen.getByText('Lapte')).toBeTruthy();
    expect(screen.getByText('items add up to 10.00, total is 11.00')).toBeTruthy();
  });

  it('says when the receipt could not be read', async () => {
    answer(true, [{ id: ID, status: 'failed' }]);
    await scan();
    await tick(2000);
    expect(screen.getByRole('alert').textContent).toContain('could not be read');
  });
});
