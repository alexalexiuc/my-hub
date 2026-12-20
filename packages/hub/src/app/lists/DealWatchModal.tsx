'use client';

import { useState } from 'react';
import type { ShopListItemView } from '@my-hub/shared/services';
import { SHOP_LIST_DEAL_TERM_MAX_LENGTH, SHOP_LIST_MAX_DEAL_TERMS } from '@my-hub/shared/constants';
import { Field, Input, Modal, Toggle } from '@/components';
import { apiFetch, ApiError } from '@/lib/utils';
import { parseDealTerms } from './lists.utils';

type DealWatchModalProps = {
  item: ShopListItemView;
  onClose: () => void;
  onSaved: () => void;
};

/** Deal alerts for one item: on / off and the catalogue words new offers are matched by. */
export function DealWatchModal({ item, onClose, onSaved }: DealWatchModalProps) {
  const [watch, setWatch] = useState(item.dealWatched || item.dealTerms.length === 0);
  const [terms, setTerms] = useState(item.dealTerms.join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = parseDealTerms(terms);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/lists/items', {
        method: 'PATCH',
        body: { itemIds: [item.id], action: watch ? 'watch' : 'unwatch', dealTerms: parsed },
        silentToast: true,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save the deal alert.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Deal alerts: ${item.text}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Save"
      submitDisabled={watch && parsed.length === 0}
      submitLoading={saving}
      className="md:max-w-sm"
    >
      <div className="flex flex-col gap-3">
        <label className="flex items-center justify-between gap-3 text-sm">
          Email me when a new catalogue has it on offer
          <Toggle checked={watch} onChange={setWatch} />
        </label>
        <Field
          label="Catalogue words"
          info={`Up to ${SHOP_LIST_MAX_DEAL_TERMS}, comma-separated, as Romanian catalogues print them. Claude fills them in when it adds an item.`}
        >
          <Input
            value={terms}
            onChange={e => setTerms(e.target.value)}
            maxLength={SHOP_LIST_MAX_DEAL_TERMS * (SHOP_LIST_DEAL_TERM_MAX_LENGTH + 2)}
            placeholder="e.g. cârnați, crenvurști, salam"
          />
        </Field>
        <p className="text-xs text-[var(--muted)]">
          One email per catalogue at most, and again only when a cheaper offer turns up.
        </p>
        {error && (
          <p role="alert" className="text-xs text-[var(--red)]">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
