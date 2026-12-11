'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ShopListSummary } from '@my-hub/shared/services';
import { Button, Card, PageHeader } from '@/components';
import { apiFetch, ApiError } from '@/lib/utils';
import { ListPicker } from './ListPicker';
import { ListChecklist } from './ListChecklist';
import { CreateListModal } from './CreateListModal';
import { ListSettingsModal } from './ListSettingsModal';
import type { DealShop, ProductGroup } from './lists.utils';

/** Remembers the list last opened on this device, so the phone reopens the shop's list. */
const SELECTED_KEY = 'lists:selected';

export default function ListsPage() {
  const [lists, setLists] = useState<ShopListSummary[] | null>(null);
  const [groups, setGroups] = useState<ProductGroup[]>([]);
  const [shops, setShops] = useState<DealShop[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{
        lists: ShopListSummary[];
        groups: ProductGroup[];
        shops: DealShop[];
      }>('/api/lists', {
        silentToast: true,
      });
      setLists(data.lists);
      setGroups(data.groups);
      setShops(data.shops);
      setError(null);
      setSelectedId(current => {
        const ids = data.lists.map(l => l.id);
        if (current !== null && ids.includes(current)) return current;
        const remembered = Number(localStorage.getItem(SELECTED_KEY));
        if (ids.includes(remembered)) return remembered;
        return data.lists.find(l => l.isDefault)?.id ?? data.lists[0]?.id ?? null;
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load your lists.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function select(id: number) {
    setSelectedId(id);
    localStorage.setItem(SELECTED_KEY, String(id));
  }

  const selected = lists?.find(l => l.id === selectedId) ?? null;

  return (
    <main className="mx-auto max-w-xl space-y-4">
      <PageHeader
        title="Lists"
        actions={
          <Button size="sm" variant="accent" onClick={() => setCreating(true)}>
            + New list
          </Button>
        }
      />

      {error && (
        <Card compact>
          <p role="alert" className="text-sm text-[var(--red)]">
            {error}
          </p>
        </Card>
      )}

      {lists && lists.length === 0 && (
        <Card compact>
          <p className="text-sm text-[var(--muted)]">
            No lists yet. Create one here, or tell Claude what you need to buy — the first item makes a
            &ldquo;Groceries&rdquo; list.
          </p>
        </Card>
      )}

      {lists && lists.length > 0 && (
        <ListPicker lists={lists} selectedId={selectedId} onSelect={select} onSettings={() => setSettingsOpen(true)} />
      )}

      {selected && <ListChecklist key={selected.id} list={selected} groups={groups} shops={shops} onChanged={load} />}

      {creating && (
        <CreateListModal
          onClose={() => setCreating(false)}
          onCreated={id => {
            setCreating(false);
            select(id);
            void load();
          }}
        />
      )}

      {settingsOpen && selected && (
        <ListSettingsModal
          list={selected}
          onClose={() => setSettingsOpen(false)}
          onChanged={() => void load()}
          onGone={() => {
            setSettingsOpen(false);
            setSelectedId(null);
            localStorage.removeItem(SELECTED_KEY);
            void load();
          }}
        />
      )}
    </main>
  );
}
