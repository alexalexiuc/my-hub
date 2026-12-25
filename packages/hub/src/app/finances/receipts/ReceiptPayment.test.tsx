import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { apiFetch } from '@/lib/utils';
import { ReceiptPayment } from './ReceiptPayment';
import type { FinishedReceiptScan } from './receipt-scan.schema';

vi.mock('@/lib/utils', async original => ({ ...(await original<typeof import('@/lib/utils')>()), apiFetch: vi.fn() }));

const payment = { id: 7, date: '2026-12-20', amount: 94, currency: 'MDL', name: 'Con Gusto' };
const scan = { id: 'r1', payment: null } as FinishedReceiptScan;

describe('ReceiptPayment', () => {
  beforeEach(() => vi.mocked(apiFetch).mockReset());

  it('lets the user choose the payment', async () => {
    const onChanged = vi.fn();
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ payments: [payment] })
      .mockResolvedValueOnce({ payment });
    render(<ReceiptPayment scan={scan} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose payment' }));
    fireEvent.click(await screen.findByRole('button', { name: /Con Gusto/ }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledWith({ ...scan, payment }));
    expect(vi.mocked(apiFetch).mock.calls[1]).toEqual([
      '/api/finances/receipts/r1/payment',
      { method: 'PUT', body: { transactionId: 7 } },
    ]);
  });

  it('removes a wrong payment', async () => {
    const onChanged = vi.fn();
    vi.mocked(apiFetch).mockResolvedValueOnce({ payment: null });
    render(<ReceiptPayment scan={{ ...scan, payment }} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledWith(scan));
  });

  it('shows nothing when the payment is not known', () => {
    const { container } = render(<ReceiptPayment scan={{ ...scan, payment: undefined }} onChanged={vi.fn()} />);
    expect(container.childElementCount).toBe(0);
  });
});
