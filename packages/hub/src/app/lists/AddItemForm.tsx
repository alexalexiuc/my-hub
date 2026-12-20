'use client';

import { useState } from 'react';
import { Button, Input, Select } from '@/components';
import { PlusOutlineIcon } from '@/components/icons';
import { apiFetch } from '@/lib/utils';
import type { ProductGroup } from './lists.utils';

type AddItemFormProps = {
  listId: number;
  /** Product groups to choose from; empty for task lists or without the deals export. */
  groups: ProductGroup[];
  onAdded: () => void;
};

/** Adds one item. Adding something already open updates it instead of duplicating it. */
export function AddItemForm({ listId, groups, onAdded }: AddItemFormProps) {
  const [text, setText] = useState('');
  const [quantity, setQuantity] = useState('');
  const [group, setGroup] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!text.trim()) return;
    setSaving(true);
    try {
      await apiFetch(`/api/lists/${listId}/items`, {
        method: 'POST',
        body: {
          items: [{ text: text.trim(), quantity: quantity.trim() || undefined, productGroup: group || undefined }],
        },
        silentToast: true,
      });
      setText('');
      setQuantity('');
      onAdded();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-wrap gap-1.5"
    >
      <Input
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Add an item…"
        aria-label="Item"
        maxLength={200}
        className="min-w-0 flex-1 basis-40 text-sm"
      />
      <Input
        value={quantity}
        onChange={e => setQuantity(e.target.value)}
        placeholder="Qty"
        aria-label="Quantity"
        maxLength={50}
        className="w-20 text-sm"
      />
      {groups.length > 0 && (
        <Select
          value={group}
          onChange={e => setGroup(e.target.value)}
          aria-label="Product group"
          options={groups.map(g => ({ value: g.id, label: g.label }))}
          className="min-w-0 flex-1 basis-32 text-sm md:max-w-44 md:flex-none"
        >
          <option value="">Group…</option>
        </Select>
      )}
      <Button
        type="submit"
        variant="accent"
        size="sm"
        disabled={!text.trim()}
        loading={saving}
        aria-label="Add item"
        className="inline-flex shrink-0 items-center"
      >
        <PlusOutlineIcon className="size-4" />
      </Button>
    </form>
  );
}
