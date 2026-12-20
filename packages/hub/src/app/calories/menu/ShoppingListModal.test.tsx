import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/utils';
import { ShoppingListModal } from './ShoppingListModal';

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils')>('@/lib/utils');
  return { ...actual, apiFetch: vi.fn() };
});

describe('ShoppingListModal', () => {
  let historyBackSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(apiFetch).mockReset();
    historyBackSpy = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => window.dispatchEvent(new PopStateEvent('popstate')));
  });

  afterEach(async () => {
    cleanup();
    await Promise.resolve();
    historyBackSpy.mockRestore();
  });

  // Adding an item cleared the load failure, and the list then read as if that item were all of it.
  it('keeps a failed load on screen after an item is added', async () => {
    vi.mocked(apiFetch)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        items: [{ id: 1, text: 'milk', quantity: null, productGroup: null, checked: false, list: 'Groceries' }],
        alreadyOnList: [],
      });
    render(<ShoppingListModal menuId="menu-1" weekLabel="Nov 23 – Nov 29" onClose={vi.fn()} />);
    await screen.findAllByText(/couldn't load the shopping list/i);

    fireEvent.change(screen.getAllByPlaceholderText('Add an item…')[0]!, { target: { value: 'milk' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add item' })[0]!);

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    await screen.findAllByText('milk');
    expect(screen.getAllByText(/couldn't load the shopping list/i).length).toBeGreaterThan(0);
  });
});
