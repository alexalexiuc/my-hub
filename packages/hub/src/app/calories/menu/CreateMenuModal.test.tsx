import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/utils';
import { CreateMenuModal } from './CreateMenuModal';

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils')>('@/lib/utils');
  return { ...actual, apiFetch: vi.fn().mockResolvedValue({}) };
});

const MONDAY = '2026-11-23';

function renderModal(gymDays?: number[]) {
  const onClose = vi.fn();
  render(
    <CreateMenuModal
      onClose={onClose}
      onCreated={vi.fn()}
      today={MONDAY}
      defaultWeekStart={MONDAY}
      gymDays={gymDays}
    />,
  );
  return { onClose };
}

function pressEscape() {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
}

describe('CreateMenuModal', () => {
  let historyBackSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // The modals' back-button entries: resolve history.back() synchronously, as Modal.test does.
    historyBackSpy = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => window.dispatchEvent(new PopStateEvent('popstate')));
  });

  afterEach(async () => {
    cleanup();
    await Promise.resolve();
    historyBackSpy.mockRestore();
  });

  it('closes straight away while nothing has been typed', () => {
    const { onClose } = renderModal();
    pressEscape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  // A typed week was lost to one stray Escape, backdrop click or Back.
  it('asks before discarding typed meals, and stays open after Cancel', async () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByPlaceholderText('e.g. Oats with banana'), { target: { value: 'Oats' } });

    pressEscape();
    const confirm = screen.getByRole('dialog', { name: 'Discard this menu?' });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Discard this menu?' })).toBeNull();
    expect(screen.getByDisplayValue('Oats')).toBeTruthy();

    // Still the topmost overlay after Cancel (once the confirm has released its history entry, on a
    // microtask), so Escape reaches it again.
    await act(async () => {
      await Promise.resolve();
    });
    pressEscape();
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Discard this menu?' })).getByRole('button', { name: 'Discard' }),
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  // The profile's schedule marked Thursday as a gym day after the user had moved it to Tuesday.
  it("marks the picked week's own gym days, and the usual ones when they can't be read", async () => {
    const gymTabs = () =>
      screen
        .getAllByRole('button')
        .filter(b => within(b).queryByTitle('Gym day'))
        .map(b => b.textContent?.slice(0, 3));
    const open = () => renderModal([3]);

    vi.mocked(apiFetch).mockResolvedValueOnce({ days: Array.from({ length: 7 }, (_, d) => ({ isGymDay: d === 1 })) });
    open();
    await waitFor(() => expect(gymTabs()).toEqual(['Tue']));
    expect(apiFetch).toHaveBeenCalledWith(
      '/api/calories/calendar',
      expect.objectContaining({ query: expect.objectContaining({ dateFrom: MONDAY, dateTo: '2026-11-29' }) }),
    );
    cleanup();

    vi.mocked(apiFetch).mockRejectedValueOnce(new Error('offline'));
    open();
    await act(async () => {
      await Promise.resolve();
    });
    expect(gymTabs()).toEqual(['Thu']);
  });

  // In the accent colour the mark disappeared on the selected day, whose background is the accent.
  it('keeps the gym mark readable on the selected day', () => {
    renderModal([0, 2]);
    const markClass = (day: RegExp) =>
      within(screen.getByRole('button', { name: day }))
        .getByTitle('Gym day')
        .closest('svg')!
        .getAttribute('class');
    // Takes the tab's own text colour.
    expect(markClass(/^Mon/)).not.toContain('text-[var(--accent)]');
    expect(markClass(/^Wed/)).toContain('text-[var(--accent)]');
  });

  // Two rows with the same error shared a React key, and the message didn't say which row it was.
  it('names the meal of each invalid row, and blocks Create', () => {
    renderModal();
    fireEvent.change(screen.getByPlaceholderText('e.g. Oats with banana'), { target: { value: 'Soup' } });
    fireEvent.click(screen.getByRole('button', { name: /add meal/i }));
    const [, second] = screen.getAllByPlaceholderText('e.g. Oats with banana');
    fireEvent.change(second!, { target: { value: 'Toast' } });
    for (const kcal of screen.getAllByLabelText('Calories')) fireEvent.change(kcal, { target: { value: '0' } });

    const alerts = screen.getAllByRole('alert').map(a => a.textContent);
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatch(/^Mon lunch: /);
    expect(alerts[1]).toMatch(/^Mon breakfast: /);
    for (const button of screen.getAllByRole('button', { name: 'Create menu' })) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
