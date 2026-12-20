'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ShopListItemView, ShopListSummary } from '@my-hub/shared/services';
import { ShopListKinds } from '@my-hub/shared/constants';
import { Button, Card, Collapsible } from '@/components';
import { apiFetch } from '@/lib/utils';
import { AddItemForm } from './AddItemForm';
import { DealWatchModal } from './DealWatchModal';
import { ItemDetailsModal } from './ItemDetailsModal';
import { ListItemRow } from './ListItemRow';
import { groupOpenItems, lastDealLabel, type DealShop, type ProductGroup } from './lists.utils';

type ListChecklistProps = {
  list: ShopListSummary;
  groups: ProductGroup[];
  /** Shop names from the deals export, for where a watched item was last found. */
  shops: DealShop[];
  /** Called after a change that moves the list's counts, so the picker stays right. */
  onChanged: () => void;
};

/** How often an open page picks up what family members (or Claude) changed. */
const REFRESH_MS = 20_000;

/** One list as a checklist: add, open items by product group (shop-aisle order), and the checked ones below. */
export function ListChecklist({ list, groups, shops, onChanged }: ListChecklistProps) {
  const [items, setItems] = useState<ShopListItemView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [watching, setWatching] = useState<ShopListItemView | null>(null);
  const [editing, setEditing] = useState<ShopListItemView | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: ShopListItemView[] }>(`/api/lists/${list.id}/items`, { silentToast: true });
      setItems(data.items);
      setError(null);
    } catch {
      setError("Couldn't load the list — it refreshes on its own, or reload the page.");
    }
  }, [list.id]);

  // Load now, then refresh while the page is visible: someone else may be shopping from the same list.
  useEffect(() => {
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  async function update(item: ShopListItemView, action: 'check' | 'uncheck' | 'remove') {
    // Optimistic: the tap shows at once; a failure reloads the list as the server has it.
    setItems(prev =>
      action === 'remove'
        ? (prev ?? []).filter(i => i.id !== item.id)
        : (prev ?? []).map(i => (i.id === item.id ? { ...i, checked: action === 'check' } : i)),
    );
    try {
      await apiFetch('/api/lists/items', { method: 'PATCH', body: { itemIds: [item.id], action }, silentToast: true });
      onChanged();
    } catch {
      setError(`Couldn't update "${item.text}".`);
      void load();
    }
  }

  async function clearChecked() {
    setClearing(true);
    try {
      await apiFetch(`/api/lists/${list.id}`, { method: 'POST', body: { action: 'clearChecked' }, silentToast: true });
      await load();
      onChanged();
    } finally {
      setClearing(false);
    }
  }

  const isShopping = list.kind === ShopListKinds.Shopping;
  const sections = items ? groupOpenItems(items, isShopping ? groups : []) : [];
  const checked = (items ?? []).filter(i => i.checked);

  return (
    <div className="space-y-3">
      <AddItemForm
        listId={list.id}
        groups={isShopping ? groups : []}
        onAdded={() => {
          void load();
          onChanged();
        }}
      />

      {error && (
        <p role="alert" className="text-xs text-[var(--red)]">
          {error}
        </p>
      )}

      {items === null && !error && <p className="py-6 text-center text-sm text-[var(--muted)]">Loading…</p>}

      {items && sections.length === 0 && (
        <p className="py-6 text-center text-sm text-[var(--muted)]">
          {checked.length ? 'All done.' : 'Nothing on this list yet.'}
        </p>
      )}

      {sections.map(section => (
        <Card key={section.id ?? 'other'} className="p-0! overflow-hidden">
          {/* One heading for an ungrouped list adds nothing; with groups it is the aisle. */}
          {(sections.length > 1 || section.id !== null) && (
            <h2 className="border-b border-[var(--border)] px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              {section.label}
            </h2>
          )}
          <ul className="divide-y divide-[var(--border)]">
            {section.items.map(item => (
              <ListItemRow
                key={item.id}
                item={item}
                onToggle={() => update(item, 'check')}
                onRemove={() => update(item, 'remove')}
                onDealWatch={isShopping ? () => setWatching(item) : undefined}
                onDetails={() => setEditing(item)}
                lastDeal={item.lastDeal ? lastDealLabel(item.lastDeal, shops) : undefined}
              />
            ))}
          </ul>
        </Card>
      ))}

      {checked.length > 0 && (
        <Collapsible
          label={`Checked (${checked.length})`}
          defaultOpen={false}
          actions={
            <Button size="xs" variant="ghost" loading={clearing} onClick={() => void clearChecked()}>
              Clear checked
            </Button>
          }
        >
          <ul className="divide-y divide-[var(--border)]">
            {checked.map(item => (
              <ListItemRow
                key={item.id}
                item={item}
                onToggle={() => update(item, 'uncheck')}
                onRemove={() => update(item, 'remove')}
              />
            ))}
          </ul>
        </Collapsible>
      )}

      {editing && (
        <ItemDetailsModal
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}

      {watching && (
        <DealWatchModal
          item={watching}
          onClose={() => setWatching(null)}
          onSaved={() => {
            setWatching(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
