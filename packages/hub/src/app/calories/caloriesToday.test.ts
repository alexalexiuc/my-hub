import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateToString } from '@my-hub/shared/utils';
import {
  caloriesHour,
  caloriesToday,
  primeCaloriesTimezone,
  setCaloriesTimezone,
  useCaloriesToday,
} from './caloriesToday';

// 22:00 UTC on Dec 19: already Dec 20 east of UTC+2, still Dec 19 west of it.
const LATE_EVENING_UTC = new Date(Date.UTC(2026, 11, 19, 22, 0));

describe('caloriesToday', () => {
  afterEach(() => {
    setCaloriesTimezone(null);
    vi.useRealTimers();
  });

  it("is the browser's today until a profile timezone is known", () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    expect(caloriesToday()).toBe(dateToString(LATE_EVENING_UTC));
  });

  it("is the profile timezone's today once it is known, whatever the browser's zone", () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    setCaloriesTimezone('+5');
    expect(caloriesToday()).toBe('2026-12-20');
    setCaloriesTimezone('-5');
    expect(caloriesToday()).toBe('2026-12-19');
    setCaloriesTimezone('Pacific/Kiritimati');
    expect(caloriesToday()).toBe('2026-12-20');
  });

  it('reads the hour in the profile timezone', () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    setCaloriesTimezone('+3');
    expect(caloriesHour()).toBe(1);
  });

  it('re-renders a component when the timezone arrives, moving it to that zone’s today', () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useCaloriesToday();
    });
    const before = renders;

    act(() => setCaloriesTimezone('+14'));

    expect(renders).toBeGreaterThan(before);
    expect(result.current).toBe('2026-12-20');
  });

  it('primes the timezone silently, without re-rendering a reader', () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useCaloriesToday();
    });
    const before = renders;

    primeCaloriesTimezone('+14');

    expect(renders).toBe(before);
    expect(caloriesToday()).toBe('2026-12-20');
  });

  it('does not re-render when the same timezone is recorded again', () => {
    setCaloriesTimezone('+2');
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useCaloriesToday();
    });
    const before = renders;

    act(() => setCaloriesTimezone('+2'));

    expect(renders).toBe(before);
  });
});
