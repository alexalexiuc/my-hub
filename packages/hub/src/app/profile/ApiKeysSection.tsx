'use client';

import { useEffect, useState } from 'react';
import { API_KEY_NAME_MAX, API_KEY_SCOPE_INFO, ApiKeyScopes, type ApiKeyScope } from '@my-hub/shared/constants';
import { Button, Card, ConfirmModal, CopyButton, Field, Input, Select } from '@/components';
import { SectionCard } from '@/components/SectionCard';
import { apiFetch } from '@/lib/utils';
import { ApiKeyRow } from './ApiKeyRow';
import type { ApiKeyInfo } from './types';

const SCOPE_OPTIONS = Object.values(ApiKeyScopes).map(value => ({ value, label: API_KEY_SCOPE_INFO[value].label }));

/** Keys for scripts and phones that send data to the Hub without signing in. */
export function ApiKeysSection() {
  const [keys, setKeys] = useState<ApiKeyInfo[] | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<ApiKeyScope>(ApiKeyScopes.BankPayments);
  const [newKey, setNewKey] = useState<{ key: string; scope: ApiKeyScope } | null>(null);
  const [deleting, setDeleting] = useState<ApiKeyInfo | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const data = await apiFetch<{ keys: ApiKeyInfo[] }>('/api/user/api-keys');
    setKeys(data.keys);
  }

  useEffect(() => {
    load().catch(() => {}); // apiFetch shows the error
  }, []);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      await load();
    } catch {
      // apiFetch shows the error
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  }

  function create(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      const made = await apiFetch<{ key: string }>('/api/user/api-keys', {
        method: 'POST',
        body: { name, scope },
        silentToast: true,
      });
      setNewKey({ key: made.key, scope });
      setName('');
    });
  }

  return (
    <SectionCard title="API keys">
      <div className="space-y-4">
        <p className="text-sm text-[var(--muted,#a1a1aa)]">
          For scripts and phone shortcuts. Each key can add one kind of data and can&apos;t read anything. Make one key
          per device, so you can delete it on its own.
        </p>

        {newKey && (
          <Card compact className="space-y-2 border-[var(--green,#6ee7b7)]/40">
            <p className="text-sm font-medium">Copy the key now. It won&apos;t be shown again.</p>
            <div className="flex items-start gap-2">
              <code className="min-w-0 flex-1 break-all font-mono text-xs">{newKey.key}</code>
              <CopyButton value={newKey.key} />
            </div>
            <p className="break-all text-xs text-[var(--muted,#a1a1aa)]">
              Send it as <code>Authorization: Bearer …</code> to{' '}
              <code>
                POST {window.location.origin}
                {API_KEY_SCOPE_INFO[newKey.scope].path}
              </code>
            </p>
            <Button size="sm" variant="secondary" onClick={() => setNewKey(null)}>
              Done
            </Button>
          </Card>
        )}

        {keys && keys.length > 0 && (
          <ul className="space-y-2">
            {keys.map(key => (
              <ApiKeyRow
                key={key.id}
                apiKey={key}
                busy={busy}
                onDelete={() => setDeleting(key)}
                onUnblock={() =>
                  void run(() =>
                    apiFetch(`/api/user/api-keys/${key.id}`, { method: 'PATCH', body: { blocked: false } }),
                  )
                }
              />
            ))}
          </ul>
        )}

        <form onSubmit={create} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Name" className="flex-1">
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              maxLength={API_KEY_NAME_MAX}
              placeholder="e.g. Home server"
              required
            />
          </Field>
          <Field label="Allowed to" className="flex-1">
            <Select value={scope} onChange={e => setScope(e.target.value as ApiKeyScope)} options={SCOPE_OPTIONS} />
          </Field>
          <Button type="submit" loading={busy} disabled={!name.trim()}>
            Create key
          </Button>
        </form>
      </div>

      {deleting && (
        <ConfirmModal
          title={`Delete "${deleting.name}"?`}
          message="Whatever uses this key stops working at once. Data it added stays."
          confirmLabel="Delete"
          loading={busy}
          onConfirm={() => void run(() => apiFetch(`/api/user/api-keys/${deleting.id}`, { method: 'DELETE' }))}
          onCancel={() => setDeleting(null)}
        />
      )}
    </SectionCard>
  );
}
