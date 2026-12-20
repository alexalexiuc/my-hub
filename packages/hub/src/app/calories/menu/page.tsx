'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from '@/lib/utils';
import { Button } from '@/components';
import { PlusOutlineIcon } from '@/components/icons';
import { GetMenuResponseSchema, GetMenusResponseSchema } from '@/app/api/calories/menu/menu.schemas';
import type { GymTime } from '@my-hub/shared/constants';
import { formatWeekRangeStr, weekStartStr } from '@my-hub/shared/utils';
import { useRefetchOnVisible } from '@/hooks/useRefetchOnVisible';
import { WeekNavigator } from './WeekNavigator';
import { EmptyState } from './EmptyState';
import { MenuDetail } from './MenuDetail';
import { CreateMenuModal } from './CreateMenuModal';
import { toLoggedMeals, nextMenuWeekStart, initialMenuWeek, latestMenu } from './menu.utils';
import type { DayTarget, LoggedMeals } from './menu.utils';
import type { WeeklyMenu, WeeklyMenuSummary } from './types';
import { useCaloriesToday } from '../caloriesToday';

export default function WeeklyMenuPage() {
  const [menus, setMenus] = useState<WeeklyMenuSummary[]>([]);
  const [selectedMenu, setSelectedMenu] = useState<WeeklyMenu | null>(null);
  const [loggedMeals, setLoggedMeals] = useState<LoggedMeals>({});
  const [gymDays, setGymDays] = useState<number[]>([]);
  /** The selected menu's own week of ranges — loaded with it, or returned when it is created. */
  const [menuTargets, setMenuTargets] = useState<DayTarget[] | null>(null);
  const [gymTime, setGymTime] = useState<GymTime | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** Week the create modal opens on — null while it's closed. */
  const [createWeek, setCreateWeek] = useState<string | null>(null);
  /** The menu the create modal offers to copy: the one on screen, else the latest one before that week. */
  const [copySource, setCopySource] = useState<WeeklyMenu | null>(null);

  // The user's today in their profile timezone, as the server sends it with every list load (until
  // then the shared store's, the browser's date if no profile has loaded). Refreshed on tab focus, so a page left
  // open overnight moves on to the new day — and on a Monday, to the new week. Read through the hook, not
  // `caloriesToday()`, so the first render matches the server-rendered HTML.
  const storeToday = useCaloriesToday();
  const [serverToday, setServerToday] = useState<string | null>(null);
  const today = serverToday ?? storeToday;
  const currentWeekStart = weekStartStr(today);
  /** The week on screen — with or without a menu. The first load moves it to `initialMenuWeek`. */
  const [selectedWeek, setSelectedWeek] = useState(currentWeekStart);
  const selectedHasMenu = menus.some(m => m.weekStart === selectedWeek);
  // The loaded menu only counts once it is the selected week's: while another week loads, the old one
  // isn't shown (or copied) under the new label.
  const shownMenu = selectedMenu?.weekStart === selectedWeek ? selectedMenu : null;
  const canPlan = selectedWeek >= currentWeekStart;

  // Bumped by every navigation. A response that comes back for an older one is dropped, so a slow
  // week (or a background refresh started before the click) can't overwrite the week on screen.
  const navToken = useRef(0);

  /**
   * Shows a week: loads its menu when one is saved, or the empty week otherwise. `silent` (a
   * background refresh) fails quietly — no toast, no banner for a fetch the user didn't start.
   * Resolves false only when the load failed and this week is still the one on screen.
   */
  const showWeek = useCallback(async (weekStart: string, menuList: WeeklyMenuSummary[], silent = false) => {
    const token = ++navToken.current;
    setSelectedWeek(weekStart);
    // A failure on the week left behind must not stay on screen over this one.
    if (!silent) setError(null);
    const summary = menuList.find(m => m.weekStart === weekStart);
    if (!summary) {
      setSelectedMenu(null);
      setLoggedMeals({});
      setMenuTargets(null);
      return true;
    }
    try {
      const detail = await apiFetch(`/api/calories/menu/${summary.menuId}`, {
        responseSchema: GetMenuResponseSchema,
        silentToast: silent,
      });
      if (token !== navToken.current) return true;
      setSelectedMenu(detail.menu);
      setLoggedMeals(toLoggedMeals(detail.loggedDays));
      setMenuTargets(detail.dayTargets);
      return true;
    } catch {
      if (token !== navToken.current) return true;
      if (!silent) setError('Failed to load menu details');
      return false;
    }
  }, []);

  /**
   * Fetches the menu list, then shows the week the page opens on (`initialMenuWeek`).
   * Given `refreshWeek`, it's a background refresh instead: no loading screen, no error shown, and
   * it stays on that week — unless the user moved to another week while it ran.
   */
  const loadMenus = useCallback(
    async (refreshWeek?: string) => {
      const silent = refreshWeek !== undefined;
      const startToken = navToken.current;
      try {
        if (!silent) setLoading(true);
        const data = await apiFetch('/api/calories/menu', {
          responseSchema: GetMenusResponseSchema,
          silentToast: silent,
        });
        setError(null);
        setMenus(data.menus);
        setGymDays(data.gymDays);
        setGymTime(data.gymTime);
        setServerToday(data.today);
        if (silent && navToken.current !== startToken) return;
        await showWeek(refreshWeek ?? initialMenuWeek(data.menus, weekStartStr(data.today)), data.menus, silent);
      } catch (e) {
        if (!silent) setError(e instanceof Error ? e.message : 'Failed to load menus');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showWeek],
  );

  useEffect(() => {
    void loadMenus();
  }, [loadMenus]);

  // Menus are often written by Claude while this tab sits open, so a week planned elsewhere shows
  // up when the tab comes back into view — staying on the week on screen.
  useRefetchOnVisible(() => loadMenus(selectedWeek));

  async function handleDelete(menuId: string) {
    setDeleting(true);
    try {
      await apiFetch(`/api/calories/menu/${menuId}`, { method: 'DELETE' });
      await loadMenus();
    } catch {
      setError('Failed to delete menu');
    } finally {
      setDeleting(false);
    }
  }

  function handleCreated(createdMenu: WeeklyMenu, createdTargets: DayTarget[] | null) {
    const { meals: _meals, ...summary } = createdMenu;
    const next = [summary, ...menus.filter(m => m.weekStart !== createdMenu.weekStart)].sort((a, b) =>
      a.weekStart.localeCompare(b.weekStart),
    );
    setMenus(next);
    setSelectedMenu(createdMenu);
    setMenuTargets(createdTargets);
    // Re-read the week rather than clearing its ticks: a re-plan keeps the days that have passed,
    // logged meals included, and clearing them showed those days as unlogged until a reload. Always,
    // not only when `menus` had the week: the list can be stale (a menu Claude saved meanwhile), and
    // the read also fills in ranges the create answer couldn't send. A menu for another week starts
    // with none: the ticks on screen are the old week's (keyed by day and meal), and would show on
    // the new one until the read landed, or for good if it failed.
    if (createdMenu.weekStart !== selectedWeek) setLoggedMeals({});
    // Tried twice: when the create answer had no ranges, this read is the only way the new menu gets
    // its targets and verdicts before a reload.
    void showWeek(createdMenu.weekStart, next, true).then(loaded => {
      if (!loaded) void showWeek(createdMenu.weekStart, next, true);
    });
  }

  // Bumped by every openCreate, so a copy source fetched for an earlier opening can't replace this one's.
  const copySourceToken = useRef(0);

  /** Opens the create modal on `week`, with a menu to copy from when there is one. */
  async function openCreate(week: string) {
    const token = ++copySourceToken.current;
    setCreateWeek(week);
    setCopySource(shownMenu);
    if (shownMenu) return;
    const source = latestMenu(menus.filter(m => m.weekStart < week));
    if (!source) return;
    // Planning an empty week: the latest earlier menu is the obvious starting point.
    const detail = await apiFetch(`/api/calories/menu/${source.menuId}`, {
      responseSchema: GetMenuResponseSchema,
      silentToast: true,
    }).catch(() => null);
    if (detail && token === copySourceToken.current) setCopySource(detail.menu);
  }

  /** A local edit makes any fetch still in flight stale: it would put back the state before the edit. */
  const markEdited = () => {
    navToken.current += 1;
  };

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-[var(--subtle)]">Loading menus…</div>;
  }

  return (
    <main className="flex flex-col gap-6 max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text)]">Weekly Menu</h1>
          <p className="text-sm text-[var(--subtle)] mt-1">
            Ask Claude to create a weekly menu plan, or build one manually.
          </p>
        </div>
        <Button
          variant="accent"
          size="sm"
          onClick={() => void openCreate(nextMenuWeekStart(menus, currentWeekStart))}
          className="shrink-0 flex items-center"
        >
          <PlusOutlineIcon className="w-4 h-4 mr-1.5" />
          {/* Once a menu exists this plans a *different* week — "Create" reads like "add something
              here" and sends people looking for the per-day "Add meal" button to the wrong place.
              Shortened on phones: the full phrasing takes 144px of a 375px row and squeezes the
              heading beside it onto two lines. */}
          {menus.length === 0 ? (
            'Create'
          ) : (
            <>
              <span className="hidden sm:inline">Plan another week</span>
              <span className="sm:hidden">Plan week</span>
            </>
          )}
        </Button>
      </div>

      {createWeek !== null && (
        <CreateMenuModal
          onClose={() => setCreateWeek(null)}
          onCreated={handleCreated}
          gymDays={gymDays}
          defaultWeekStart={createWeek}
          existingWeekStarts={menus.map(m => m.weekStart)}
          copyFrom={copySource}
          today={today}
        />
      )}

      {error && (
        <div className="rounded-xl border border-[var(--red)] bg-[var(--red-d)] px-4 py-3 text-sm text-[var(--red)]">
          {error}
        </div>
      )}

      {menus.length === 0 ? (
        <EmptyState
          title="No weekly menus yet"
          hint={
            <>
              Ask Claude: <span className="italic">&quot;Plan my meals for next week&quot;</span> or use the Create
              button above.
            </>
          }
        />
      ) : (
        <div className="flex flex-col gap-6">
          <WeekNavigator
            menus={menus}
            selectedWeek={selectedWeek}
            currentWeekStart={currentWeekStart}
            onSelectWeek={week => void showWeek(week, menus)}
          />

          {!selectedHasMenu && (
            <EmptyState
              title={`No menu for ${formatWeekRangeStr(selectedWeek)}`}
              hint={
                canPlan ? (
                  <>
                    Ask Claude: <span className="italic">&quot;Plan my meals for this week&quot;</span>, or plan it
                    here.
                  </>
                ) : (
                  'Nothing was planned for this week.'
                )
              }
              action={
                canPlan && (
                  <Button
                    variant="accent"
                    size="sm"
                    onClick={() => void openCreate(selectedWeek)}
                    className="flex items-center"
                  >
                    <PlusOutlineIcon className="mr-1.5 h-4 w-4" />
                    Plan this week
                  </Button>
                )
              }
            />
          )}

          {selectedHasMenu && !shownMenu && !error && (
            <div className="flex h-32 items-center justify-center text-sm text-[var(--subtle)]">Loading menu…</div>
          )}

          {shownMenu && (
            <MenuDetail
              menu={shownMenu}
              loggedMeals={loggedMeals}
              gymDays={gymDays}
              dayTargets={menuTargets ?? []}
              gymTime={gymTime}
              onMetaUpdated={meta => {
                setSelectedMenu(prev => (prev ? { ...prev, ...meta } : prev));
                setMenus(prev => prev.map(m => (m.menuId === shownMenu.menuId ? { ...m, ...meta } : m)));
              }}
              onMealLogChanged={(day, mealType, logged) => {
                markEdited();
                setLoggedMeals(prev => {
                  const key = `${day}:${mealType}`;
                  if (logged) return { ...prev, [key]: true };
                  const { [key]: _removed, ...rest } = prev;
                  return rest;
                });
              }}
              onMealSwapped={(day, updated) => {
                markEdited();
                setSelectedMenu(prev =>
                  prev
                    ? {
                        ...prev,
                        meals: prev.meals.map(m =>
                          m.dayOfWeek === day && m.mealType === updated.mealType ? { ...m, ...updated } : m,
                        ),
                      }
                    : prev,
                );
              }}
              onMealAdded={(_day, added) => {
                markEdited();
                setSelectedMenu(prev => (prev ? { ...prev, meals: [...prev.meals, added] } : prev));
              }}
              onMealDeleted={(day, mealType) => {
                markEdited();
                setSelectedMenu(prev =>
                  prev
                    ? { ...prev, meals: prev.meals.filter(m => !(m.dayOfWeek === day && m.mealType === mealType)) }
                    : prev,
                );
              }}
              onDelete={handleDelete}
              deleting={deleting}
              isCurrentWeek={shownMenu.weekStart === currentWeekStart}
              today={today}
            />
          )}
        </div>
      )}
    </main>
  );
}
