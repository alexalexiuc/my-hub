import { API_KEY_SCOPE_INFO } from '@my-hub/shared/constants';
import { Button, Card } from '@/components';
import type { ApiKeyInfo } from './types';

type ApiKeyRowProps = {
  apiKey: ApiKeyInfo;
  busy: boolean;
  onDelete: () => void;
  onUnblock: () => void;
};

export function ApiKeyRow({ apiKey, busy, onDelete, onUnblock }: ApiKeyRowProps) {
  const { name, scope, keyPrefix, lastUsedAt, blockedAt } = apiKey;
  const lastUsed = lastUsedAt ? `last used ${new Date(lastUsedAt).toLocaleString()}` : 'never used';
  return (
    <li>
      <Card compact className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="mt-0.5 text-xs text-[var(--muted,#a1a1aa)]">
            {API_KEY_SCOPE_INFO[scope].label} · <code>{keyPrefix}…</code> · {lastUsed}
          </p>
          {blockedAt && (
            <p className="mt-0.5 text-xs text-[var(--red,#f87171)]">
              Blocked: too many requests several times in a row
            </p>
          )}
        </div>
        {blockedAt && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={onUnblock}>
            Unblock
          </Button>
        )}
        <Button size="sm" variant="danger" disabled={busy} onClick={onDelete}>
          Delete
        </Button>
      </Card>
    </li>
  );
}
