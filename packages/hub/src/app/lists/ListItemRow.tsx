'use client';

import type { ShopListItemView } from '@my-hub/shared/services';
import { Checkbox } from '@/components';
import { BellOutlineIcon, TrashOutlineIcon } from '@/components/icons';
import { cn } from '@/lib/utils';

type ListItemRowProps = {
  item: ShopListItemView;
  onToggle: () => void;
  onRemove: () => void;
  /** Opens the deal-alert editor; only for open items on shopping lists. */
  onDealWatch?: () => void;
};

/** One item: the whole row is the tap target for checking it off; the bell edits deal alerts; the bin removes it. */
export function ListItemRow({ item, onToggle, onRemove, onDealWatch }: ListItemRowProps) {
  const details = [
    item.note,
    item.source?.startsWith('weekly-menu:') ? 'from the weekly menu' : null,
    item.addedBy && item.addedBy !== 'you' ? `added by ${item.addedBy}` : null,
  ].filter(Boolean);

  return (
    <li className="flex items-center gap-3 px-4">
      <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
        <Checkbox checked={item.checked} onChange={onToggle} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className={cn('text-sm', item.checked ? 'text-[var(--subtle)] line-through' : 'text-[var(--text)]')}>
            {item.text}
          </span>
          {item.quantity && <span className="ml-1.5 text-xs text-[var(--muted)]">{item.quantity}</span>}
          {details.length > 0 && (
            <span className="block truncate text-[11px] text-[var(--subtle)]">{details.join(' · ')}</span>
          )}
        </span>
      </label>
      {onDealWatch && (
        <button
          type="button"
          onClick={onDealWatch}
          aria-label={`Deal alerts for ${item.text}`}
          aria-pressed={item.dealWatched}
          title={item.dealWatched ? `Watching deals: ${item.dealTerms.join(', ')}` : 'Watch for deals'}
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md transition-colors hover:text-[var(--accent)]',
            item.dealWatched ? 'text-[var(--accent)]' : 'text-[var(--subtle)]',
          )}
        >
          <BellOutlineIcon className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${item.text}`}
        className="flex size-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:text-[var(--red)]"
      >
        <TrashOutlineIcon className="size-3.5" />
      </button>
    </li>
  );
}
