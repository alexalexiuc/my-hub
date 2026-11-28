import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealLog } from '@my-hub/shared/types';
import { apiFetch } from '@/lib/utils';
import { MealModal } from './MealModal';

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils')>('@/lib/utils');
  return { ...actual, apiFetch: vi.fn().mockResolvedValue({}) };
});

const MEAL = {
  id: 1,
  mealId: 'meal-1',
  description: 'Chicken and rice',
  mealType: 'lunch',
  date: '2026-11-20',
  kcal: 600,
  protein: 40,
  carbs: 60,
  fat: 15,
  notes: null,
} as unknown as MealLog;

function renderModal(meal: MealLog) {
  render(<MealModal date="2026-11-20" meal={meal} gymTime={null} onClose={vi.fn()} onSaved={vi.fn()} />);
}

async function saveWithBlankKcal() {
  fireEvent.change(screen.getByLabelText(/calories \(kcal\)/i), { target: { value: '' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
  await waitFor(() => expect(apiFetch).toHaveBeenCalled());
  return vi.mocked(apiFetch).mock.calls[0]![1] as { body: { kcal: number | null } };
}

describe('MealModal editing calories', () => {
  beforeEach(() => vi.mocked(apiFetch).mockClear());

  // FR-33: refilling a cleared field from the macros made a meal's calories impossible to remove.
  it('clears the calories of a meal that had them', async () => {
    renderModal(MEAL);
    expect((await saveWithBlankKcal()).body.kcal).toBeNull();
  });

  it('still works calories out from the macros for a meal that never had any', async () => {
    renderModal({ ...MEAL, kcal: null } as unknown as MealLog);
    expect((await saveWithBlankKcal()).body.kcal).toBe(535); // 40×4 + 60×4 + 15×9
  });
});
