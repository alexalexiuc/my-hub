import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { apiFetch } from '@/lib/utils';
import { ReceiptPayment } from './ReceiptPayment';
import type { FinishedReceiptScan } from './receipt-scan.schema';

vi.mock('@/lib/utils', async original => ({ ...(await original<typeof import('@/lib/utils')>()), apiFetch: vi.fn() }));

const payment = { id: 7, date: '2026-12-20', amount: 94, currency: 'MDL', name: 'Con Gusto' };
const options = {
  payments: [
    { ...payment, hasReceipt: false },
    { ...payment, id: 8, name: 'The Kebab Shop', hasReceipt: true },
  ],
  accounts: [{ id: 3, name: 'Wallet' }],
  accountId: null,
};
const scan = { id: 'r1', payment: null } as FinishedReceiptScan;

describe('ReceiptPayment', () => {
  beforeEach(() => vi.mocked(apiFetch).mockReset());

  it('lets the user choose the payment', async () => {
    const onChanged = vi.fn();
    vi.mocked(apiFetch).mockResolvedValueOnce(options).mockResolvedValueOnce({ payment });
    render(<ReceiptPayment scan={scan} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add or choose payment' }));
    fireEvent.click(await screen.findByRole('button', { name: /Con Gusto/ }));
    await vi.waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith({ ...scan, payment, paymentAdded: false, waiting: false }),
    );
    expect(vi.mocked(apiFetch).mock.calls[1]).toEqual([
      '/api/finances/receipts/r1/payment',
      { method: 'PUT', body: { transactionId: 7 } },
    ]);
  });

  it('also offers a payment that has a receipt, and says so', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(options).mockResolvedValueOnce({ payment });
    render(<ReceiptPayment scan={scan} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add or choose payment' }));
    expect((await screen.findByRole('button', { name: /Con Gusto/ })).textContent).not.toContain('has a receipt');
    fireEvent.click(screen.getByRole('button', { name: /The Kebab Shop.*has a receipt/ }));
    await vi.waitFor(() => expect(vi.mocked(apiFetch).mock.calls[1]?.[1]?.body).toEqual({ transactionId: 8 }));
  });

  it('adds a new payment to the chosen account', async () => {
    const onChanged = vi.fn();
    vi.mocked(apiFetch).mockResolvedValueOnce(options).mockResolvedValueOnce({ payment });
    render(<ReceiptPayment scan={scan} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add or choose payment' }));
    fireEvent.change(await screen.findByLabelText('Account'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await vi.waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ payment, paymentAdded: true })),
    );
    expect(vi.mocked(apiFetch).mock.calls[1]?.[1]).toEqual({ method: 'POST', body: { accountId: 3 } });
  });

  it('removes a wrong payment', async () => {
    const onChanged = vi.fn();
    vi.mocked(apiFetch).mockResolvedValueOnce(options).mockResolvedValueOnce({ payment: null });
    render(<ReceiptPayment scan={{ ...scan, payment }} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: /Con Gusto.*tap to change/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledWith({ ...scan, paymentAdded: false, waiting: false }));
  });

  it('shows nothing when the payment is not known', () => {
    const { container } = render(<ReceiptPayment scan={{ ...scan, payment: undefined }} onChanged={vi.fn()} />);
    expect(container.childElementCount).toBe(0);
  });
});
