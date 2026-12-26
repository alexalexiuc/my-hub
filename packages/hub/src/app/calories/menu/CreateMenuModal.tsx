'use client';

import { useState } from 'react';
import { Modal, Button, ConfirmModal, DatePicker } from '@/components';
import { ClipboardIcon } from '@/components/icons';
import { DAY_LABELS_SHORT, DaysOfWeekValues, MealTypesValues } from '@my-hub/shared/constants';
import type { DayOfWeek } from '@my-hub/shared/constants';
import { omitNullish, formatWeekRangeStr, shiftDateStr, weekStartStr } from '@my-hub/shared/utils';
import { apiFetch } from '@/lib/utils';
import {
  CreateMenuSchema,
  CreateMenuResponseSchema,
  GetShoppingListResponseSchema,
  hasDuplicateMealSlot,
} from '@/app/api/calories/menu/menu.schemas';
import { dateForDay, firstOpenDay, weekGymDays, type DayTarget } from './menu.utils';
import { CreateMenuDayTabs } from './CreateMenuDayTabs';
import { CreateMenuMealEditor } from './CreateMenuMealEditor';
import {
  MACRO_KEYS,
  MenuMealFormSchema,
  existingMenuMealFormValues,
  makeRow,
  menuMealFormToBody,
} from './menu-form.schema';
import type { MealFormRow, MacroKey } from './menu-form.schema';
import type { WeeklyMenu } from './types';
import { MEAL_LABEL } from '../constants';
import { useCalendarDays } from '../calendar/useCalendarDays';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type DayMeals = Record<DayOfWeek, MealFormRow[]>;

function initialDayMeals(): DayMeals {
  return Object.fromEntries(DaysOfWeekValues.map(d => [d, [makeRow()]])) as DayMeals;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  onClose: () => void;
  /** The created menu, with its week of ranges as the menu detail sends them (null if they couldn't be read). */
  onCreated: (menu: WeeklyMenu, dayTargets: DayTarget[] | null) => void;
  /** The usual weekly gym days, shown until the picked week's own have loaded (or if they can't be). */
  gymDays?: number[];
  defaultWeekStart?: string;
  /** Weeks that already hold a menu — submitting one of these re-plans it from today on. */
  existingWeekStarts?: string[];
  /** The menu on screen, offered as a starting point — most weeks resemble the one before them. */
  copyFrom?: WeeklyMenu | null;
  /** The user's today (their profile timezone): days before it can't be planned. */
  today: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CreateMenuModal({
  onClose,
  onCreated,
  gymDays = [],
  defaultWeekStart,
  existingWeekStarts = [],
  copyFrom = null,
  today,
}: Props) {
  const thisMonday = weekStartStr(today);
  const [weekStart, setWeekStart] = useState(defaultWeekStart ?? thisMonday);
  const { days: weekDays } = useCalendarDays({ dateFrom: weekStart, dateTo: shiftDateStr(weekStart, 6) });
  const [dayMeals, setDayMeals] = useState<DayMeals>(initialDayMeals);
  // Opens on the week's first day still open: today in the current week, Monday in a future one.
  const [activeDay, setActiveDay] = useState<DayOfWeek>(() => firstOpenDay(weekStart, today));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [copied, setCopied] = useState<{
    title: string | null;
    notes: string | null;
    shoppingList: { text: string; quantity: string | null; productGroup: string | null }[];
  } | null>(null);

  /**
   * Fill the form from an existing week. Days already past are skipped: their tabs are disabled,
   * so rows there would be invisible and unremovable. Everything lands as editable rows rather
   * than being submitted directly — the point is a starting draft, not a blind duplicate.
   *
   * The title, prep notes and shopping list come along too: all three describe the meals being
   * copied, so carrying the meals alone would leave the user regenerating things whose content
   * is already correct. The groceries live on the shopping list, hence the extra fetch; all of them
   * come along, bought ones included, since the new week needs them again.
   */
  async function copyMealsFrom(source: WeeklyMenu) {
    const filled = initialDayMeals();

    for (const meal of source.meals) {
      if (dateForDay(weekStart, meal.dayOfWeek) < today) continue;
      // Reuses the meal→form mapping the edit modal already relies on.
      const row: MealFormRow = { id: crypto.randomUUID(), ...existingMenuMealFormValues(meal) };
      // initialDayMeals seeds one blank row per day; the first copied meal takes its place.
      const existing = filled[meal.dayOfWeek];
      const isSeedRow = existing.length === 1 && !existing[0]?.description;
      filled[meal.dayOfWeek] = isSeedRow ? [row] : [...existing, row];
    }

    setDayMeals(filled);
    // Show what landed: a source week planned from midweek has nothing on the tab that was open.
    const firstFilled = DaysOfWeekValues.find(d => filled[d].some(r => r.description));
    if (firstFilled !== undefined) setActiveDay(firstFilled);

    // A failed list fetch must not lose the meals that already landed — the copy is still useful
    // without it, so this degrades rather than throws.
    let shoppingList: NonNullable<typeof copied>['shoppingList'] = [];
    try {
      const data = await apiFetch(`/api/calories/menu/${source.menuId}/shopping-list`, {
        responseSchema: GetShoppingListResponseSchema,
      });
      shoppingList = data.items.map(({ text, quantity, productGroup }) => ({ text, quantity, productGroup }));
    } catch {
      // Losing the list must not lose the meals that already landed.
    }

    setCopied({ title: source.title, notes: source.notes, shoppingList });
  }

  /** What the last copy brought across beyond the meals, which the day tabs already show. */
  const copiedExtras = (() => {
    if (!copied) return null;
    const listCount = copied.shoppingList.length;
    const parts = [
      copied.title ? 'the title' : null,
      copied.notes ? 'prep notes' : null,
      listCount > 0 ? `${listCount} grocery item${listCount === 1 ? '' : 's'}` : null,
    ].filter(Boolean);
    return parts.length > 0 ? `Also copied: ${parts.join(', ')}.` : null;
  })();

  // ---------------------------------------------------------------------------
  // Meal row helpers
  // ---------------------------------------------------------------------------

  // A new row takes the first meal type the day doesn't use yet — always Lunch made the second
  // row on a day a duplicate slot the moment it got a description.
  function addRow(day: DayOfWeek) {
    setDayMeals(prev => {
      const used = new Set(prev[day].map(r => r.mealType));
      return { ...prev, [day]: [...prev[day], makeRow(MealTypesValues.find(t => !used.has(t)))] };
    });
  }

  function removeRow(day: DayOfWeek, id: string) {
    setDayMeals(prev => ({ ...prev, [day]: prev[day].filter(r => r.id !== id) }));
  }

  function updateRow(day: DayOfWeek, id: string, patch: Partial<Omit<MealFormRow, 'id'>>) {
    setDayMeals(prev => ({
      ...prev,
      [day]: prev[day].map(r => (r.id === id ? { ...r, ...patch } : r)),
    }));
  }

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------

  // Rows with a non-empty description, per day — the single source of truth for "what actually
  // gets submitted", reused by the meal count, the duplicate-slot check, and the submit payload
  // so all three can never disagree about what counts as a filled row.
  //
  // Days already past contribute nothing, whatever their rows hold. Copying into a future week
  // fills all seven days; stepping back to the current week then leaves those rows in state with
  // their tabs disabled — visible to no one, removable by no one, and otherwise still submitted.
  const filledRowsPerDay = Object.fromEntries(
    DaysOfWeekValues.map(d => [
      d,
      dateForDay(weekStart, d) < today ? [] : dayMeals[d].filter(r => r.description.trim().length > 0),
    ]),
  ) as Record<DayOfWeek, MealFormRow[]>;

  // Each filled row checked with the single-meal editor's schema, so the week form refuses what
  // the API would (a 0 kcal plan, a decimal kcal, a macro over the cap) before a 400 sinks the menu.
  // Each names its row's meal, and is keyed by the row: two rows can share a message.
  const rowErrors = DaysOfWeekValues.flatMap(d =>
    filledRowsPerDay[d].flatMap(r => {
      const parsed = MenuMealFormSchema.safeParse(r);
      if (parsed.success) return [];
      const message = `${DAY_LABELS_SHORT[d]} ${MEAL_LABEL[r.mealType].toLowerCase()}: ${parsed.error.issues[0]?.message}`;
      return [{ key: `${d}-${r.id}`, message }];
    }),
  );

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      // The single-meal editor's mapping: decimal macros stay decimal (parseInt cut 32.5 g to 32).
      const meals = DaysOfWeekValues.flatMap(d =>
        filledRowsPerDay[d].map(r => {
          const { mealType, description, ...amounts } = menuMealFormToBody(r);
          return { dayOfWeek: d, mealType, description, ...omitNullish(amounts) };
        }),
      );

      const data = await apiFetch('/api/calories/menu', {
        method: 'POST',
        // omitNullish so a copy with no title or no notes doesn't send empty strings.
        body: {
          weekStart,
          meals,
          ...omitNullish({
            title: copied?.title ?? undefined,
            notes: copied?.notes ?? undefined,
            shoppingList: copied?.shoppingList.length ? copied.shoppingList : undefined,
          }),
        },
        bodySchema: CreateMenuSchema,
        responseSchema: CreateMenuResponseSchema,
      });

      onCreated(data.menu, data.dayTargets);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create menu');
    } finally {
      setSubmitting(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const rows = dayMeals[activeDay];
  const mealCountPerDay = Object.fromEntries(DaysOfWeekValues.map(d => [d, filledRowsPerDay[d].length])) as Record<
    DayOfWeek,
    number
  >;

  const toNum = (s: string) => Number(s) || 0;
  const zeroTotals = (): Record<MacroKey, number> => ({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  // Sum all macros for a day in a single pass over the rows that will be saved — not blank rows,
  // nor rows left on days that have passed.
  const dayTotals = (day: DayOfWeek): Record<MacroKey, number> =>
    filledRowsPerDay[day].reduce((acc, r) => {
      for (const k of MACRO_KEYS) acc[k] += toNum(r[k]);
      return acc;
    }, zeroTotals());

  const activeTotals = dayTotals(activeDay);
  const weekTotals = DaysOfWeekValues.reduce<Record<MacroKey, number>>((acc, d) => {
    const t = dayTotals(d);
    for (const k of MACRO_KEYS) acc[k] += t[k];
    return acc;
  }, zeroTotals());
  const hasWeeklyMacros = weekTotals.protein > 0 || weekTotals.carbs > 0 || weekTotals.fat > 0;

  // Each day's calendar date (depends only on weekStart) — computed once and reused below.
  const dayDates = Object.fromEntries(DaysOfWeekValues.map(d => [d, dateForDay(weekStart, d)])) as Record<
    DayOfWeek,
    string
  >;
  // All available days (days strictly before today are excluded regardless of week)
  const availableDays = DaysOfWeekValues.filter(d => dayDates[d] >= today);
  // Reported, not enforced. A day without meals is a legitimate plan — the menu page renders one
  // as "No meals planned", deleting a day's last meal afterwards is allowed, and `calories_plan_week`
  // can write a week with gaps. Blocking here only at creation forbade a state reachable a second
  // later by hand, and it deadlocked "Copy meals from" whenever the source week had an empty day.
  const missingDays = availableDays.filter(d => mealCountPerDay[d] === 0);
  // Each (day, mealType) slot may appear at most once — the DB enforces this with a
  // unique constraint, so surface the conflict here instead of silently collapsing it.
  const duplicateSlotDays = DaysOfWeekValues.filter(d =>
    hasDuplicateMealSlot(filledRowsPerDay[d].map(r => ({ dayOfWeek: d, mealType: r.mealType }))),
  );
  // Mirrors the API's `meals.min(1)`: the only real floor is that the week isn't entirely empty.
  const totalMeals = DaysOfWeekValues.reduce<number>((sum, d) => sum + mealCountPerDay[d], 0);
  const canSubmit = totalMeals > 0 && duplicateSlotDays.length === 0 && rowErrors.length === 0;
  // The API re-plans rather than merges: from today on, the week's meals and logged-meal markers
  // are replaced. Say so before, not after.
  const replacesExisting = existingWeekStarts.includes(weekStart);

  // A week of typed meals is too much to lose to a stray backdrop click, Escape or Back: ask first.
  // Returning false tells the Modal it stays open, so Back and Escape still reach it after Cancel.
  const hasDraft = DaysOfWeekValues.some(d => dayMeals[d].some(r => r.description.trim().length > 0));
  const requestClose = () => {
    if (!hasDraft) return onClose();
    setConfirmingDiscard(true);
    return false;
  };

  return (
    <Modal
      title="Create weekly menu"
      onClose={requestClose}
      onSubmit={() => void handleSubmit()}
      submitLabel={replacesExisting ? 'Replace menu' : 'Create menu'}
      submitDisabled={!canSubmit}
      submitLoading={submitting}
      className="md:max-w-2xl"
      scrollable={false}
    >
      <div className="flex flex-col gap-4 overflow-y-auto p-4 md:p-6 flex-1">
        {error && (
          <div className="rounded-lg border border-[var(--red)] bg-[var(--red-d)] px-3 py-2 text-sm text-[var(--red)]">
            {error}
          </div>
        )}

        {/* Week selector — current week and future only */}
        <DatePicker
          month={weekStart}
          dateMode="week"
          minMonth={thisMonday}
          onChange={({ month: newWeekStart }) => {
            if (!newWeekStart) return;
            setWeekStart(newWeekStart);
            if (dateForDay(newWeekStart, activeDay) < today) setActiveDay(firstOpenDay(newWeekStart, today));
          }}
          fullBleed={false}
        />

        {/* Offered rather than applied: copying is the common case, but it must not overwrite a
            form the user has already started filling in. Styled as a real button — as quiet muted
            text it was indistinguishable from the hint line below and nobody found it. */}
        {copyFrom && copyFrom.weekStart !== weekStart && copyFrom.meals.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void copyMealsFrom(copyFrom)}
            className="self-start inline-flex items-center gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20"
          >
            <ClipboardIcon className="size-4" />
            Copy meals from {formatWeekRangeStr(copyFrom.weekStart)}
          </Button>
        )}

        {/* Named explicitly — the meals are visible in the tabs, these are not */}
        {copiedExtras && <p className="-mt-1 text-[11px] text-[var(--subtle)]">{copiedExtras}</p>}

        {replacesExisting && (
          <div className="rounded-lg border border-[var(--amber)] bg-[var(--amber-d)] px-3 py-2 text-xs text-[var(--amber)]">
            {formatWeekRangeStr(weekStart)} already has a menu. Creating one here <strong>replaces</strong> it from
            today on — the meals logged from today are removed too; days that have passed keep their plan. To change a
            single meal, close this and use the pencil on that meal instead.
          </div>
        )}

        <CreateMenuDayTabs
          activeDay={activeDay}
          onSelectDay={setActiveDay}
          mealCountPerDay={mealCountPerDay}
          dayDates={dayDates}
          today={today}
          gymDays={weekGymDays(weekDays, gymDays)}
        />

        <CreateMenuMealEditor
          activeDay={activeDay}
          rows={rows}
          totals={activeTotals}
          onAddRow={() => addRow(activeDay)}
          onRemoveRow={id => removeRow(activeDay, id)}
          onUpdateRow={(id, patch) => updateRow(activeDay, id, patch)}
        />

        {weekTotals.kcal > 0 && (
          <div className="flex flex-col items-end gap-0.5 text-xs text-[var(--subtle)] shrink-0 self-end">
            <span>Weekly: {weekTotals.kcal} kcal</span>
            {hasWeeklyMacros && (
              <span>
                P {weekTotals.protein}g · C {weekTotals.carbs}g · F {weekTotals.fat}g
              </span>
            )}
          </div>
        )}
      </div>

      {/* Validation summary — always visible above the footer regardless of scroll position */}
      <div className="shrink-0 px-4 pb-2 md:px-6">
        {duplicateSlotDays.length > 0 && (
          <p className="text-xs text-[var(--red)]">
            Duplicate meal types on: {duplicateSlotDays.map(d => DAY_LABELS_SHORT[d]).join(', ')} — each type can appear
            once per day
          </p>
        )}
        {rowErrors.map(({ key, message }) => (
          <p key={key} className="text-xs text-[var(--red)]" role="alert">
            {message}
          </p>
        ))}
        {totalMeals === 0 ? (
          <p className="text-xs text-[var(--amber)]">Add at least one meal to create the menu</p>
        ) : missingDays.length > 0 ? (
          /* Stated, not enforced — a partly planned week is a normal thing to save. */
          <p className="text-xs text-[var(--subtle)]">
            No meals planned for {missingDays.map(d => DAY_LABELS_SHORT[d]).join(', ')} — you can add them later
          </p>
        ) : duplicateSlotDays.length === 0 ? (
          <p className="text-xs text-[var(--green)]">All days have at least one meal ✓</p>
        ) : null}
      </div>

      {confirmingDiscard && (
        <ConfirmModal
          title="Discard this menu?"
          message="The meals you've entered haven't been saved."
          confirmLabel="Discard"
          onConfirm={onClose}
          onCancel={() => setConfirmingDiscard(false)}
        />
      )}
    </Modal>
  );
}
