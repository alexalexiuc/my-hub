'use client';

import { useState, useEffect, useRef } from 'react';
import { MeasurementTypes, measurementTypeDefinitions } from '@my-hub/shared/constants';
import { dayCalorieTargets, dayMacroTargets, latestWeightKg, shiftDateStr } from '@my-hub/shared/utils';
import { Button, DatePicker } from '@/components';
import { mealEvents } from './mealEvents';
import { MealsSection } from './MealsSection';
import { NextMealCard } from './NextMealCard';
import { MacroChart } from './MacroChart';
import { DayTotalsCard } from './DayTotalsCard';
import { LastSevenDays } from './LastSevenDays';
import { MeasurementModal } from './MeasurementModal';
import { sumMealTotals } from './calories.utils';
import { STREAK_LOOKBACK_DAYS } from './constants';
import { setCaloriesSelectedDate } from './selectedDate';
import { useRefetchOnVisible } from '@/hooks/useRefetchOnVisible';
import { PageError, PageLoading } from './ui';
import { useCalorieProfile } from './useCalorieProfile';
import { useMealsForDate } from './useMealsForDate';
import { useCalendarDays } from './calendar/useCalendarDays';
import { caloriesHour, caloriesToday, useCaloriesToday } from './caloriesToday';

function greeting() {
  const h = caloriesHour();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function TodayPage() {
  const {
    profile,
    measurements: latestMeasurements,
    loading: profileLoading,
    error: profileError,
    reload: reloadProfile,
  } = useCalorieProfile();
  const [loggingWeight, setLoggingWeight] = useState(false);

  const today = useCaloriesToday();
  const [selectedDate, setSelectedDate] = useState(today);
  const { meals: dayMeals, error: mealsError } = useMealsForDate(selectedDate);
  // True while the user is on "today" rather than a day they picked: a page left open overnight
  // then moves on to the new day instead of showing yesterday as if it were still today.
  const followsToday = useRef(true);

  // The layout's Add meal buttons log to the day on screen; cleared on leave so they fall back
  // to today everywhere else.
  useEffect(() => {
    setCaloriesSelectedDate(selectedDate);
  }, [selectedDate]);
  useEffect(() => () => setCaloriesSelectedDate(null), []);

  // The page opens on the browser's today; once the profile's timezone lands, "today" can be a
  // different date (device and profile in different zones, around midnight). Follow it there.
  useEffect(() => {
    if (followsToday.current) setSelectedDate(today);
  }, [today]);

  function handleDateChange(date: string) {
    followsToday.current = date === caloriesToday();
    setSelectedDate(date);
  }

  // Claude logs meals while this page sits open — catch up when the user comes back (the
  // profile hook reloads itself). A new day already loads everything for that day, so only an
  // unchanged day needs the `changed` nudge.
  useRefetchOnVisible(async () => {
    const now = caloriesToday();
    if (followsToday.current && selectedDate !== now) handleDateChange(now);
    else mealEvents.emit('changed');
  });

  // The day's range as the server resolves it — the one rule, with finished days frozen. Within the
  // streak window this is the same request the seven-day strip makes (`useCalendarDays` shares it),
  // so picking a recent day needs no request at all; an older day loads just itself.
  const windowFrom = shiftDateStr(today, -(STREAK_LOOKBACK_DAYS - 1));
  const { days: calendarDays, error: calendarError } = useCalendarDays(
    selectedDate >= windowFrom
      ? { dateFrom: windowFrom, dateTo: today }
      : { dateFrom: selectedDate, dateTo: selectedDate },
  );
  // Matched by date, so the previous day's range never shows under a new one while it loads.
  const serverRange = calendarDays?.find(d => d.date === selectedDate);

  if (profileError) return <PageError error={profileError} />;
  if (profileLoading) return <PageLoading />;

  // Null while the day loads or after it failed: its totals are then unknown, not zero. Showing
  // "0 kcal" and offering to log an already-logged meal would invite a duplicate.
  const totals = dayMeals && sumMealTotals(dayMeals);
  const range =
    serverRange ??
    // Until it arrives: today follows the live rule anyway, while a past day may be frozen at another
    // range, so its goal stays unknown (null) rather than one that would then jump.
    (selectedDate >= today ? dayCalorieTargets(profile, latestWeightKg(latestMeasurements), selectedDate) : null);
  const remainingKcal = totals && range?.target != null ? range.target - totals.kcal : null;
  // Protein stays the profile's every day; a gym day's bonus goes to carbs (`dayMacroTargets`). So
  // while a past day's range loads, whether it was a gym day is unknown, and so is its carbs goal:
  // null, like the kcal goal, rather than the plain profile value that would then jump.
  const dayMacros = dayMacroTargets(profile, range);
  const macroGoals = range ? dayMacros : { ...dayMacros, carbs: null };
  const goalProtein = macroGoals.protein;
  const isToday = selectedDate === today;
  const weighedToday = latestMeasurements.some(m => m.typeKey === MeasurementTypes.Weight && m.date === today);

  return (
    <main>
      {loggingWeight && (
        <MeasurementModal
          measurementTypes={measurementTypeDefinitions}
          defaultTypeKey={MeasurementTypes.Weight}
          onClose={() => setLoggingWeight(false)}
          onSaved={() => {
            setLoggingWeight(false);
            void reloadProfile(true);
            // A weigh-in can move a TDEE-based target, which the day's range comes from.
            mealEvents.emit('changed');
          }}
        />
      )}

      {/* Greeting + date picker */}
      <div className="mb-4">
        <div className="mb-1 text-xs text-[var(--subtle)]">{greeting()}</div>
        <DatePicker
          dateMode="day"
          month={selectedDate}
          currentMonth={today}
          maxMonth={today}
          onChange={({ day }) => day && handleDateChange(day)}
        />
      </div>

      {/* 3-part grid: left = 1 part, right = 2 parts.
          The wide column comes first in the DOM so that on a phone — where the grid collapses to
          a stack — the plan leads instead of sitting below the donut and the macro card. Columns
          are placed explicitly rather than left to auto-flow, so that source order doesn't decide
          the desktop layout. Rows are deliberately *not* placed: `NextMealCard` renders nothing on
          a day with no plan, and a reserved row would leave a hole above the meals list. */}
      <div className="flex flex-col gap-4 md:grid md:grid-cols-3 md:items-start">
        <div className="flex flex-col gap-4 md:col-start-2 md:col-span-2">
          {isToday && !weighedToday && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--blue-d)] px-4 py-2.5">
              <span className="text-sm text-[var(--text)]">No weigh-in today</span>
              <Button variant="neutral" size="sm" onClick={() => setLoggingWeight(true)}>
                Log weight
              </Button>
            </div>
          )}
          {/* Mounted at once, not after the meals, so its plan loads alongside them; keyed on the day
              so it starts empty on each one. */}
          <NextMealCard key={selectedDate} date={selectedDate} loggedMeals={dayMeals} remainingKcal={remainingKcal} />
          {mealsError ? (
            <p className="rounded-xl border border-[var(--red)] bg-[var(--red-d)] px-4 py-3 text-sm text-[var(--red)]">
              Couldn&apos;t load this day&apos;s meals: {mealsError}
            </p>
          ) : (
            // Keyed on the day, so its local notes ("nothing to copy") don't follow you to another.
            <MealsSection
              key={selectedDate}
              meals={dayMeals ?? []}
              loading={dayMeals === null}
              selectedDate={selectedDate}
              gymTime={profile?.gymTime ?? null}
              onChanged={() => mealEvents.emit('changed')}
            />
          )}
        </div>

        {/* Left column (col-span-1): what's left, the week so far, macro split */}
        <div className="flex flex-col gap-4 md:col-start-1 md:row-start-1">
          <DayTotalsCard
            totals={totals}
            mealsError={mealsError}
            range={range}
            rangeFailed={calendarError}
            goalProtein={goalProtein}
          />

          <LastSevenDays proteinGoalG={goalProtein} selectedDate={selectedDate} />

          {totals && (
            <MacroChart
              protein={totals.protein}
              carbs={totals.carbs}
              fat={totals.fat}
              kcal={totals.kcal}
              goalProtein={goalProtein}
              goalCarbs={macroGoals.carbs}
              goalFat={macroGoals.fat}
            />
          )}
        </div>
      </div>
    </main>
  );
}
