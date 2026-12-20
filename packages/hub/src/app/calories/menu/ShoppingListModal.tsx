'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/utils';
import { Modal, Button } from '@/components';
import { ClipboardIcon } from '@/components/icons';
import {
  AddShoppingItemsSchema,
  AddShoppingItemsResponseSchema,
  GetShoppingListResponseSchema,
  UpdateShoppingItemSchema,
} from '@/app/api/calories/menu/menu.schemas';
import { ShoppingListItems } from './ShoppingListItems';
import type { ShoppingItem } from './ShoppingListItems';

interface Props {
  menuId: string;
  weekLabel: string;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Component — the week's groceries. They live on the user's shopping list (shared
// with family when that list is shared); the assistant (via MCP) writes them, and
// the user can add, check off, and remove items here or on the list itself.
// ---------------------------------------------------------------------------

export function ShoppingListModal({ menuId, weekLabel, onClose }: Props) {
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept apart from `error`, which each add or remove clears: after a failed load, adding "milk" hid
  // the failure and the list read as if milk were all of it.
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/calories/menu/${menuId}/shopping-list`, { responseSchema: GetShoppingListResponseSchema })
      .then(data => {
        if (!cancelled) setItems(data.items);
      })
      .catch(() => {
        // Not "no list yet": that would tell the user a list Claude wrote doesn't exist.
        if (!cancelled) setLoadError("Couldn't load the shopping list — close and reopen to try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [menuId]);

  async function handleAdd(text: string): Promise<boolean> {
    setError(null);
    try {
      const data = await apiFetch(`/api/calories/menu/${menuId}/shopping-list`, {
        method: 'POST',
        body: { texts: [text] },
        bodySchema: AddShoppingItemsSchema,
        responseSchema: AddShoppingItemsResponseSchema,
        silentToast: true,
      });
      // An item already open on the shopping list is not added twice.
      if (data.alreadyOnList.length > 0) setError(`"${text}" is already on the shopping list`);
      setItems(data.items);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add the item");
      return false;
    }
  }

  function toggle(item: ShoppingItem) {
    const checked = !item.checked;
    // Optimistic update; revert if the server rejects the change
    setItems(prev => prev.map(i => (i.id === item.id ? { ...i, checked } : i)));
    apiFetch(`/api/calories/menu/${menuId}/shopping-list/${item.id}`, {
      method: 'PATCH',
      body: { checked },
      bodySchema: UpdateShoppingItemSchema,
      silentToast: true,
    }).catch(() => {
      setItems(prev => prev.map(i => (i.id === item.id ? { ...i, checked: !checked } : i)));
    });
  }

  async function remove(item: ShoppingItem) {
    setError(null);
    try {
      await apiFetch(`/api/calories/menu/${menuId}/shopping-list/${item.id}`, {
        method: 'DELETE',
        silentToast: true,
      });
      setItems(prev => prev.filter(i => i.id !== item.id));
    } catch {
      setError(`Couldn't remove "${item.text}" — try again.`);
    }
  }

  function copyAll() {
    const text = items.map(i => `- ${i.text}${i.quantity ? ` (${i.quantity})` : ''}`).join('\n');
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => setError("Couldn't copy — your browser blocked clipboard access."),
    );
  }

  const total = items.length;
  const checkedCount = items.filter(i => i.checked).length;
  const lists = [...new Set(items.map(i => i.list))];

  return (
    <Modal title="Shopping List" onClose={onClose} className="md:max-w-sm">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 -mt-1">
          <p className="text-xs text-[var(--muted)]">{weekLabel}</p>
          {total > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={copyAll}
              className="inline-flex items-center gap-1"
            >
              <ClipboardIcon className="size-3.5" />
              {copied ? 'Copied' : 'Copy all'}
            </Button>
          )}
        </div>

        {total > 0 && (
          <div className="flex items-center gap-2">
            <div className="flex-1 h-1 rounded-full bg-[var(--card3)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${(checkedCount / total) * 100}%` }}
              />
            </div>
            <span className="text-xs text-[var(--muted)] shrink-0">
              {checkedCount}/{total}
            </span>
          </div>
        )}

        <ShoppingListItems
          items={items}
          loading={loading}
          error={[loadError, error].filter(Boolean).join(' ') || null}
          onAdd={handleAdd}
          onToggle={toggle}
          onRemove={item => void remove(item)}
        />

        <p className="text-[10px] text-[var(--subtle)] text-center border-t border-[var(--border)] pt-3">
          {lists.length > 0
            ? `On your shopping list ${lists.map(l => `"${l}"`).join(', ')} — everyone on it sees the same items. `
            : 'Items go on your default shopping list. '}
          <Link href="/lists" className="text-[var(--accent)]">
            Open Lists
          </Link>
        </p>
      </div>
    </Modal>
  );
}
