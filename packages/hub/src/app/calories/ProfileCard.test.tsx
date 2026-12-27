import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CalorieProfile } from '@my-hub/shared/types';
import { apiFetch } from '@/lib/utils';
import { ProfileCard } from './ProfileCard';

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils')>('@/lib/utils');
  return { ...actual, apiFetch: vi.fn().mockResolvedValue({}) };
});

const PROFILE = {
  id: 1,
  userId: 'user-1',
  age: 36,
  sex: 'male',
  heightCm: 181.5,
  activityLevel: 'moderately_active',
  goalType: 'weight_loss',
  // The value that used to kill the form: not a multiple of the old step="0.1".
  goalWeeklyRateKg: 0.75,
  goalStartDate: '2026-07-01',
  goalStartWeightKg: 97.4,
  goalTargetWeightKg: 87.9,
  goalMinCalories: null,
  goalMaxCalories: null,
  goalProtein: null,
  goalCarbs: null,
  goalFat: null,
  gymDays: [0, 2, 4],
  gymDayCalorieBonus: 300,
  gymTime: 'evening',
  notes: null,
  createdAt: new Date('2026-07-01T00:00:00Z'),
  updatedAt: new Date('2026-09-18T00:00:00Z'),
} as unknown as CalorieProfile;

const MEASUREMENTS = [
  { typeKey: 'weight', value: 90.25, date: '2026-09-18', typeLabel: 'Weight', typeUnit: 'kg' },
] as never;

/**
 * Each labelled field now carries an info trigger whose accessible name repeats the field name
 * ("About Goal weight (kg)"), so a loose label regex matches both it and the control. These queries
 * mean the control.
 */
const INPUT = { selector: 'input' } as const;

function renderEditing() {
  const view = render(<ProfileCard profile={PROFILE} latestMeasurements={MEASUREMENTS} onUpdated={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /edit/i }));
  return view;
}

describe('ProfileCard', () => {
  beforeEach(() => vi.clearAllMocks());

  // A profile from before birth dates has only the age: it stays in use, and saving must not wipe it.
  it('shows the stored age until a birth date is added, then the age it gives', async () => {
    renderEditing();
    expect(screen.getByText('Using age 36 until you add it')).toBeTruthy();

    const birthDate = `${new Date().getFullYear() - 40}-01-01`;
    fireEvent.change(screen.getByLabelText(/birth date/i, INPUT), { target: { value: birthDate } });
    expect(screen.getByText('40 years old')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const body = vi.mocked(apiFetch).mock.calls[0]![1]!.body as Record<string, unknown>;
    expect(body.birthDate).toBe(birthDate);
    expect(body).not.toHaveProperty('age');
  });

  // A date input reports '' while a part is missing, which used to be saved as "clear the birth date".
  it('refuses a half-typed birth date instead of clearing the saved one', async () => {
    const profile = { ...PROFILE, birthDate: '1990-05-14' } as CalorieProfile;
    render(<ProfileCard profile={profile} latestMeasurements={MEASUREMENTS} onUpdated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));

    const input = screen.getByLabelText(/birth date/i, INPUT);
    fireEvent.change(input, { target: { value: '' } });
    Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a full, real date')).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
    // On a phone the field is far above Save.
    expect(document.activeElement).toBe(input);

    // Emptied on purpose, it is cleared.
    Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(vi.mocked(apiFetch).mock.calls[0]![1]!.body).toMatchObject({ birthDate: null });
  });

  it("doesn't clear a birth date saved elsewhere while the form was open", async () => {
    renderEditing();
    fireEvent.change(screen.getByLabelText(/height/i, INPUT), { target: { value: '180' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const { body } = vi.mocked(apiFetch).mock.calls[0]![1]!;
    expect(body).toMatchObject({ heightCm: 180 });
    expect(body).not.toHaveProperty('birthDate');
  });

  /**
   * A number input whose stored value fails native constraint validation blocks form submission in
   * the browser *before* React's onSubmit runs — no error, no request, no clue. `step="0.1"` on the
   * weekly rate did exactly that to every profile with a rate of 0.75, which the MCP tool accepts
   * and which is a common choice. The form must be able to save back whatever the system stored.
   */
  it('accepts stored decimal values that a fixed step would reject', () => {
    renderEditing();

    const rate = screen.getByLabelText(/rate \(kg\/week\)/i, INPUT) as HTMLInputElement;
    expect(rate.value).toBe('0.75');
    expect(rate.step).toBe('any');
    expect(rate.checkValidity()).toBe(true);

    // Same class of failure on every other decimal field the rest of the system can write.
    for (const label of [/height/i, /^weight/i, /goal weight/i, /gym day bonus|bonus/i]) {
      const field = screen.queryByLabelText(label, INPUT) as HTMLInputElement | null;
      if (!field || field.type !== 'number') continue;
      expect(field.step, `${field.name} should not constrain granularity`).toBe('any');
      expect(field.checkValidity(), `${field.name} rejects its own stored value`).toBe(true);
    }
  });

  // The same failure from the other side: a native max="2" made a stored rate of 2.5 block Save
  // silently. Ranges are the schema's job, with a message; the form never validates natively.
  it('checks ranges in the schema, never with native constraints that block submit silently', () => {
    renderEditing();

    const rate = screen.getByLabelText(/rate \(kg\/week\)/i, INPUT) as HTMLInputElement;
    expect(rate.max).toBe('');
    expect(rate.closest('form')!.noValidate).toBe(true);
  });

  it('pre-fills the goal weight from the profile', () => {
    renderEditing();

    expect((screen.getByLabelText(/goal weight/i, INPUT) as HTMLInputElement).value).toBe('87.9');
  });

  /**
   * Goal weight's explanation used to live in its placeholder, where it was both unreadable (wider
   * than the input, gone on the first keystroke) and literally broken — the string carried an
   * unprocessed `—` escape, so the dash rendered as those six characters.
   */
  it('explains goal weight behind an info icon rather than in the placeholder', () => {
    renderEditing();

    const input = screen.getByLabelText(/goal weight/i, INPUT) as HTMLInputElement;
    expect(input.placeholder).toBe('Optional');
    expect(input.placeholder).not.toContain('\\u');

    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'About Goal weight (kg)' }));
    expect(screen.getByRole('tooltip').textContent).toMatch(/estimates a finish date/i);
  });

  it("doesn't re-post the opened weight over a newer weigh-in that arrived while editing", async () => {
    const onUpdated = vi.fn();
    const { rerender } = render(
      <ProfileCard profile={PROFILE} latestMeasurements={MEASUREMENTS} onUpdated={onUpdated} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));

    // A weigh-in logged through Claude lands while the form is open (the profile reloads on focus).
    const newer = [{ ...(MEASUREMENTS as unknown as object[])[0], value: 89.4, date: '2026-09-19' }] as never;
    rerender(<ProfileCard profile={PROFILE} latestMeasurements={newer} onUpdated={onUpdated} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    const paths = vi.mocked(apiFetch).mock.calls.map(([path]) => path);
    expect(paths).toEqual(['/api/calories/profile']);
  });

  // The weigh-in goes first: a goal set in the same save takes its starting weight from it. It has
  // no date, so the server dates it by the profile's timezone rather than the browser's.
  it('logs a changed weight before saving the profile, dated by the server', async () => {
    const onUpdated = vi.fn();
    render(<ProfileCard profile={PROFILE} latestMeasurements={MEASUREMENTS} onUpdated={onUpdated} />);
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.change(screen.getByLabelText(/^weight/i, INPUT), { target: { value: '89' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    const { calls } = vi.mocked(apiFetch).mock;
    expect(calls.map(([path]) => path)).toEqual(['/api/calories/measurements', '/api/calories/profile']);
    expect(calls[0]![1]).toMatchObject({ body: { typeKey: 'weight', value: 89, localDate: expect.any(String) } });
    expect((calls[0]![1] as { body: object }).body).not.toHaveProperty('date');
  });

  // Otherwise reopening Edit offered the old weight, although the new one was stored.
  it('reloads after the weigh-in saves but the profile save fails', async () => {
    const onUpdated = vi.fn();
    vi.mocked(apiFetch).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('boom'));
    render(<ProfileCard profile={PROFILE} latestMeasurements={MEASUREMENTS} onUpdated={onUpdated} />);
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.change(screen.getByLabelText(/^weight/i, INPUT), { target: { value: '89' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onUpdated).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('offers no goal weight for a maintain goal, which has no finish line', () => {
    render(
      <ProfileCard
        profile={{ ...PROFILE, goalType: 'maintain' } as CalorieProfile}
        latestMeasurements={MEASUREMENTS}
        onUpdated={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));

    expect(screen.queryByLabelText(/goal weight/i, INPUT)).toBeNull();
  });
});
