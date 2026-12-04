'use client';

import { useState } from 'react';
import { ShopListKinds, type ShopListKind } from '@my-hub/shared/constants';
import { Field, Input, Modal, Select, Textarea, Toggle } from '@/components';
import { apiFetch, ApiError } from '@/lib/utils';

type CreateListModalProps = {
  onClose: () => void;
  onCreated: (id: number) => void;
};

/** New list: name, what goes on it (Claude routes items by this), shopping or tasks, and whether it is the default. */
export function CreateListModal({ onClose, onCreated }: CreateListModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<ShopListKind>(ShopListKinds.Shopping);
  const [makeDefault, setMakeDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const { list } = await apiFetch<{ list: { id: number } }>('/api/lists', {
        method: 'POST',
        body: { name: name.trim(), description: description.trim() || null, kind, makeDefault },
        silentToast: true,
      });
      onCreated(list.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't create the list.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="New list"
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Create"
      submitDisabled={!name.trim()}
      submitLoading={saving}
      className="md:max-w-sm"
    >
      <div className="flex flex-col gap-3">
        <Field label="Name">
          <Input value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="e.g. Pharmacy" />
        </Field>
        <Field label="What goes on it" info="Claude picks the list for a new item from this.">
          <Textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="e.g. Medicine and vitamins"
          />
        </Field>
        <Field label="Kind">
          <Select
            value={kind}
            onChange={e => setKind(e.target.value as ShopListKind)}
            options={[
              { value: ShopListKinds.Shopping, label: 'Shopping' },
              { value: ShopListKinds.Tasks, label: 'Tasks (chores, home jobs)' },
            ]}
          />
        </Field>
        <label className="flex items-center justify-between gap-3 text-sm">
          Make it my default list
          <Toggle checked={makeDefault} onChange={setMakeDefault} />
        </label>
        {error && (
          <p role="alert" className="text-xs text-[var(--red)]">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
