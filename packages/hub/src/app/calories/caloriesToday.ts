import { useSyncExternalStore } from 'react';
import { currentDateString, localHour } from '@my-hub/shared/utils';

/**
 * The profile timezone — the zone the server dates meals, weigh-ins and finished days by. Every
 * calories surface reads "today" from it, so the Today page, the seven-day strip and the Weekly Menu
 * agree around midnight even when the device sits in another timezone than the profile. The calories
 * layout primes it from the server before any page renders (`CaloriesTimezone`); `useCalorieProfile`
 * records it too, for the dashboard widget outside that layout. `null` until then (or when the
 * profile has none): "today" is then the browser's, as the server falls back to the client's too.
 */
let timezone: string | null = null;
const listeners = new Set<() => void>();

/**
 * Sets the timezone during render without notifying anyone — for `CaloriesTimezone`, which renders
 * ahead of the calories sidebar and pages so their first render already reads it. Silent because a
 * notification mid-render would update other components while this one renders; `useCaloriesToday`
 * re-checks the store when it subscribes, so nothing is left stale. Browser only: on the server this
 * module is shared between requests, and one user's timezone must not leak into another's render.
 */
export function primeCaloriesTimezone(next: string | null) {
  if (typeof window === 'undefined') return;
  timezone = next;
}

/** Records the profile timezone and re-renders its readers; called by `useCalorieProfile` on every load. */
export function setCaloriesTimezone(next: string | null) {
  if (next === timezone) return;
  timezone = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The user's today (YYYY-MM-DD) in the profile timezone — for event handlers and plain functions. */
export function caloriesToday(): string {
  return currentDateString(timezone);
}

/** The current hour (0–23) in the profile timezone. */
export function caloriesHour(): number {
  return localHour(timezone);
}

/**
 * The user's today in the profile timezone, re-rendering when the timezone first arrives. Read
 * afresh on every render, so a page that re-renders after midnight (a refetch on coming back)
 * moves on to the new day.
 */
export function useCaloriesToday(): string {
  const tz = useSyncExternalStore(
    subscribe,
    () => timezone,
    () => null,
  );
  return currentDateString(tz);
}
