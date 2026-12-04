'use client';

import { useState } from 'react';
import type { ShopListSummary } from '@my-hub/shared/services';
import { Button, ConfirmModal, Field, Input, Modal, Textarea } from '@/components';
import { apiFetch, ApiError } from '@/lib/utils';

type ListSettingsModalProps = {
  list: ShopListSummary;
  onClose: () => void;
  /** The list changed (name, members, default). */
  onChanged: () => void;
  /** The list is no longer the user's (deleted or left). */
  onGone: () => void;
};

/**
 * A list's settings. Everyone: make it the default. The owner: name, description, members, delete. A member:
 * leave.
 */
export function ListSettingsModal({ list, onClose, onChanged, onGone }: ListSettingsModalProps) {
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState(list.description ?? '');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'delete' | 'leave' | null>(null);

  /** Runs one request; a user mistake (unknown email, duplicate name) shows in the modal. */
  async function run(request: () => Promise<unknown>, after: () => void = onChanged): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await request();
      after();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong — try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const action = (body: object) => () => apiFetch(`/api/lists/${list.id}`, { method: 'POST', body, silentToast: true });
  const detailsChanged = name.trim() !== list.name || description.trim() !== (list.description ?? '');

  return (
    <>
      <Modal title="List settings" onClose={onClose} className="md:max-w-sm">
        <div className="flex flex-col gap-4">
          {list.isOwner ? (
            <>
              <Field label="Name">
                <Input value={name} onChange={e => setName(e.target.value)} maxLength={100} />
              </Field>
              <Field label="What goes on it" info="Claude picks the list for a new item from this.">
                <Textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={2} />
              </Field>
              {detailsChanged && (
                <Button
                  size="sm"
                  variant="accent"
                  loading={busy}
                  disabled={!name.trim()}
                  onClick={() =>
                    void run(() =>
                      apiFetch(`/api/lists/${list.id}`, {
                        method: 'PATCH',
                        body: { name: name.trim(), description: description.trim() || null },
                        silentToast: true,
                      }),
                    )
                  }
                >
                  Save
                </Button>
              )}

              <Field label="Shared with">
                <ul className="flex flex-col gap-1.5">
                  {list.sharedWith.length === 0 && <li className="text-sm text-[var(--muted)]">Only you</li>}
                  {list.sharedWith.map(p => (
                    <li key={p.email} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{p.name ? `${p.name} (${p.email})` : p.email}</span>
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void run(action({ action: 'unshare', email: p.email }))}
                      >
                        Remove
                      </Button>
                    </li>
                  ))}
                </ul>
              </Field>
              <form
                className="flex gap-1.5"
                onSubmit={e => {
                  e.preventDefault();
                  void run(action({ action: 'share', email: email.trim() })).then(ok => ok && setEmail(''));
                }}
              >
                <Input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="my-hub user's email"
                  aria-label="Share with email"
                  className="min-w-0 flex-1 text-sm"
                />
                <Button type="submit" size="sm" variant="neutral" disabled={!email.trim() || busy}>
                  Share
                </Button>
              </form>
            </>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              {list.owner.name || list.owner.email} owns this list; only they can rename it or change who is on it.
            </p>
          )}

          {error && (
            <p role="alert" className="text-xs text-[var(--red)]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
            {!list.isDefault && (
              <Button
                size="sm"
                variant="neutral"
                disabled={busy}
                onClick={() => void run(action({ action: 'setDefault' }))}
              >
                Make default
              </Button>
            )}
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => setConfirming(list.isOwner ? 'delete' : 'leave')}
            >
              {list.isOwner ? 'Delete list' : 'Leave list'}
            </Button>
          </div>
        </div>
      </Modal>

      {confirming && (
        <ConfirmModal
          title={confirming === 'delete' ? 'Delete this list?' : 'Leave this list?'}
          message={
            confirming === 'delete'
              ? `"${list.name}" and its items are deleted for everyone on it.`
              : `"${list.name}" stays with its owner; you can be added again later.`
          }
          confirmLabel={confirming === 'delete' ? 'Delete' : 'Leave'}
          loading={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() =>
            void run(
              confirming === 'delete'
                ? () => apiFetch(`/api/lists/${list.id}`, { method: 'DELETE', silentToast: true })
                : action({ action: 'leave' }),
              onGone,
            ).then(() => setConfirming(null))
          }
        />
      )}
    </>
  );
}
