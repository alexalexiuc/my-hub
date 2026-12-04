'use client';

import type { ShopListSummary } from '@my-hub/shared/services';
import { IconButton } from '@/components';
import { GearOutlineIcon } from '@/components/icons';
import { cn } from '@/lib/utils';
import { membersLine } from './lists.utils';

type ListPickerProps = {
  lists: ShopListSummary[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onSettings: () => void;
};

/** The user's lists as a row of chips (open item count on each), and who the selected one is shared with. */
export function ListPicker({ lists, selectedId, onSelect, onSettings }: ListPickerProps) {
  const selected = lists.find(l => l.id === selectedId);
  const person = (p: { name: string | null; email: string }) => p.name || p.email;

  return (
    <div className="space-y-2">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Lists">
        {lists.map(l => (
          <button
            key={l.id}
            type="button"
            role="tab"
            aria-selected={l.id === selectedId}
            onClick={() => onSelect(l.id)}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors',
              l.id === selectedId
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
                : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--accent)]',
            )}
          >
            {l.name}
            {l.openItems > 0 && <span className="text-xs opacity-75">{l.openItems}</span>}
          </button>
        ))}
      </div>

      {selected && (
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs text-[var(--muted)]">
            {selected.isDefault && <span className="text-[var(--accent)]">Default · </span>}
            {membersLine(person(selected.owner), selected.isOwner, selected.sharedWith.map(person))}
            {selected.description && ` · ${selected.description}`}
          </p>
          <IconButton
            variant="ghost"
            label="List settings"
            icon={<GearOutlineIcon className="size-4" />}
            onClick={onSettings}
          />
        </div>
      )}
    </div>
  );
}
