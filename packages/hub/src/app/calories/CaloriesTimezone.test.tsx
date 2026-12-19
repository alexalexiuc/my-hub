import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateToString } from '@my-hub/shared/utils';
import { CaloriesTimezone } from './CaloriesTimezone';
import { caloriesToday, setCaloriesTimezone, useCaloriesToday } from './caloriesToday';

// 22:00 UTC on Dec 19 is already Dec 20 at UTC+14.
const LATE_EVENING_UTC = new Date(Date.UTC(2026, 11, 19, 22, 0));

/** Reads "today" while rendering, the way the sidebar's Add Meal and the pages do. */
function RenderTimeReader() {
  return <p data-testid="plain">{caloriesToday()}</p>;
}

function HookReader() {
  return <p data-testid="hook">{useCaloriesToday()}</p>;
}

describe('CaloriesTimezone', () => {
  afterEach(() => {
    setCaloriesTimezone(null);
    vi.useRealTimers();
  });

  // The Weekly Menu and Reports never load the profile, so on a direct load of those pages the
  // sidebar's Add Meal fell back to the browser's date and could log a meal to the wrong day.
  it('gives components rendered after it the profile timezone on their first render', () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    const plainRenders: string[] = [];
    function RecordingReader() {
      plainRenders.push(caloriesToday());
      return null;
    }

    render(
      <>
        <CaloriesTimezone timezone="+14" />
        <RecordingReader />
        <RenderTimeReader />
        <HookReader />
      </>,
    );

    expect(plainRenders[0]).toBe('2026-12-20');
    expect(screen.getByTestId('plain').textContent).toBe('2026-12-20');
    expect(screen.getByTestId('hook').textContent).toBe('2026-12-20');
  });

  it('leaves "today" on the browser date when the profile has no timezone', () => {
    vi.useFakeTimers({ now: LATE_EVENING_UTC });
    render(
      <>
        <CaloriesTimezone timezone={null} />
        <RenderTimeReader />
      </>,
    );
    expect(screen.getByTestId('plain').textContent).toBe(dateToString(LATE_EVENING_UTC));
  });
});
