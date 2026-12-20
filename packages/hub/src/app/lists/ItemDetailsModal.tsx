'use client';

import { useState } from 'react';
import type { ShopListItemView } from '@my-hub/shared/services';
import {
  SHOP_LIST_ITEM_LOCATION_MAX_LENGTH,
  SHOP_LIST_ITEM_SHOP_MAX_LENGTH,
  SHOP_LIST_ITEM_URL_MAX_LENGTH,
} from '@my-hub/shared/constants';
import { mapsUrlFor } from '@my-hub/shared/utils';
import { Field, Input, Modal } from '@/components';
import { apiFetch, ApiError } from '@/lib/utils';

type ItemDetailsModalProps = {
  item: ShopListItemView;
  onClose: () => void;
  onSaved: () => void;
};

/** Details of one item (its metadata): the shop, a product link for online items, a map location for physical ones. */
export function ItemDetailsModal({ item, onClose, onSaved }: ItemDetailsModalProps) {
  const [shop, setShop] = useState(item.metadata.shop ?? '');
  const [url, setUrl] = useState(item.metadata.url ?? '');
  const [location, setLocation] = useState(item.metadata.location ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mapUrl = mapsUrlFor(location);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/lists/items', {
        method: 'PATCH',
        body: { itemIds: [item.id], action: 'details', metadata: { shop, url, location } },
        silentToast: true,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save the details.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Details: ${item.text}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel="Save"
      submitLoading={saving}
      className="md:max-w-sm"
    >
      <div className="flex flex-col gap-3">
        <Field label="Shop">
          <Input
            value={shop}
            onChange={e => setShop(e.target.value)}
            maxLength={SHOP_LIST_ITEM_SHOP_MAX_LENGTH}
            placeholder="e.g. Kaufland Botanica, Emag"
          />
        </Field>
        <Field label="Product link" info="For something bought online.">
          <Input
            type="url"
            value={url}
            onChange={e => setUrl(e.target.value)}
            maxLength={SHOP_LIST_ITEM_URL_MAX_LENGTH}
            placeholder="https://…"
          />
        </Field>
        <Field
          label="Location"
          info="Coordinates, a Plus Code, a Google / Apple Maps or Waze link, or an address — as the map app gives it."
        >
          <Input
            value={location}
            onChange={e => setLocation(e.target.value)}
            maxLength={SHOP_LIST_ITEM_LOCATION_MAX_LENGTH}
            placeholder="e.g. 47.0105, 28.8638 or 8GR4+2X Chișinău"
          />
        </Field>
        {mapUrl && (
          <a
            href={mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-[var(--accent)] hover:underline"
          >
            Check it on the map
          </a>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--red)]">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
