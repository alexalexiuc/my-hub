'use client';

import { primeCaloriesTimezone } from './caloriesToday';

type CaloriesTimezoneProps = {
  /** The signed-in user's profile timezone, read on the server by the calories layout. */
  timezone: string | null;
};

/**
 * Hands the profile timezone to `caloriesToday`, so every calories page dates "today" by it from its
 * first render — the Weekly Menu and Reports too, which never load the profile, and the sidebar's
 * Add Meal on whichever page was opened first. Rendered first in the layout, ahead of the sidebar
 * and the page, since they read "today" while rendering. Renders nothing.
 */
export function CaloriesTimezone({ timezone }: CaloriesTimezoneProps) {
  primeCaloriesTimezone(timezone);
  return null;
}
