'use client';

import type { ShopListItemView } from '@my-hub/shared/services';
import { Checkbox } from '@/components';
import { mapsUrlFor } from '@my-hub/shared/utils';
import { BellOutlineIcon, InfoCircleIcon, TrashOutlineIcon } from '@/components/icons';
import { cn } from '@/lib/utils';

type ListItemRowProps = {
  item: ShopListItemView;
  onToggle: () => void;
  onRemove: () => void;
  /** Opens the deal-alert editor; only for open items on shopping lists. */
  onDealWatch?: () => void;
  /** Opens the details editor (shop, link, location…); only for open items. */
  onDetails?: () => void;
  /** Where a watched item was last found on offer ("Kaufland · 189,90 MDL · 3 Dec"); links to the offer. */
  lastDeal?: string;
};

const linkClass = 'text-[var(--accent)] hover:underline';

/**
 * One item: the whole row is the tap target for checking it off; the shop's link / map open from the details line;
 * the info button edits its details, the bell deal alerts; the bin removes it. A watched item that was found on offer
 * shows where, last.
 */
export function ListItemRow({ item, onToggle, onRemove, onDealWatch, onDetails, lastDeal }: ListItemRowProps) {
  const { shop, url } = item.metadata;
  const mapUrl = mapsUrlFor(item.metadata.location);
  const hasDetails = Object.keys(item.metadata).length > 0;
  const details = [
    shop,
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
          {(details.length > 0 || url || mapUrl) && (
            <span className="block truncate text-[11px] text-[var(--subtle)]">
              {details.join(' · ')}
              {url && (
                <>
                  {details.length > 0 && ' · '}
                  <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    link
                  </a>
                </>
              )}
              {mapUrl && (
                <>
                  {(details.length > 0 || url) && ' · '}
                  <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    map
                  </a>
                </>
              )}
            </span>
          )}
          {lastDeal && (
            <span className="block text-[11px] text-[var(--muted)]">
              Last deal:{' '}
              {item.lastDeal?.url ? (
                <a
                  href={item.lastDeal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={item.lastDeal.product}
                  className={linkClass}
                >
                  {lastDeal}
                </a>
              ) : (
                <span title={item.lastDeal?.product}>{lastDeal}</span>
              )}
            </span>
          )}
        </span>
      </label>
      {onDetails && (
        <button
          type="button"
          onClick={onDetails}
          aria-label={`Details of ${item.text}`}
          title={hasDetails ? 'Edit details' : 'Add details'}
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md transition-colors hover:text-[var(--accent)]',
            hasDetails ? 'text-[var(--accent)]' : 'text-[var(--subtle)]',
          )}
        >
          <InfoCircleIcon className="size-3.5" />
        </button>
      )}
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
