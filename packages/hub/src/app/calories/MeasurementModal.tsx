'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { MeasurementType } from '@my-hub/shared/types';
import type { MeasurementWithType } from '@my-hub/shared/services';
import { apiFetch } from '@/lib/utils';
import { toast } from 'sonner';
import { Modal, Input, SearchableSelect } from '@/components';
import { dateToString } from '@my-hub/shared/utils';
import { FieldCard } from './ui';
import { validateMeasurementForm } from './measurement-form.utils';
import { downscalePhoto, measurementPhotoUrl } from './measurement-photo.utils';

type MeasurementModalProps = {
  measurementTypes: MeasurementType[];
  defaultTypeKey?: string;
  /** Pass an existing entry to edit it in place; omit to log a new one. */
  measurement?: MeasurementWithType;
  onClose: () => void;
  onSaved: () => void;
};

export function MeasurementModal({
  measurementTypes,
  defaultTypeKey,
  measurement,
  onClose,
  onSaved,
}: MeasurementModalProps) {
  const isEdit = !!measurement;
  const today = dateToString(new Date());
  const [saving, setSaving] = useState(false);
  const formId = useId();
  const [form, setForm] = useState({
    typeKey: measurement?.typeKey ?? defaultTypeKey ?? '',
    value: measurement?.value?.toString() ?? '',
    date: measurement?.date ?? today,
    notes: measurement?.notes ?? '',
  });

  // Photo: `undefined` = leave the stored one as it is, a Blob = upload it, null = remove the stored one.
  const [photo, setPhoto] = useState<Blob | null | undefined>(undefined);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [newPhotoUrl, setNewPhotoUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!(photo instanceof Blob)) return setNewPhotoUrl(null);
    const url = URL.createObjectURL(photo);
    setNewPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const storedPhotoUrl = measurement ? measurementPhotoUrl(measurement) : null;
  const previewUrl = photo === undefined ? storedPhotoUrl : newPhotoUrl;

  async function handlePhotoPicked(file: File | undefined) {
    if (!file) return;
    setPreparingPhoto(true);
    try {
      setPhoto(await downscalePhoto(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read that photo');
    } finally {
      setPreparingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const selectedType = measurementTypes.find(t => t.key === form.typeKey);
  const errors = validateMeasurementForm(form, today);
  const invalid = !form.typeKey || !form.value || !!errors.value || !!errors.date || preparingPhoto;

  const typeOptions = measurementTypes.map(t => ({
    id: t.key,
    value: `${t.label} (${t.unit})`,
  }));

  async function savePhoto(measurementId: number) {
    const endpoint = `/api/calories/measurements/${measurementId}/photo`;
    if (photo instanceof Blob) {
      const body = new FormData();
      body.append('photo', photo, 'photo.jpg');
      await apiFetch(endpoint, { method: 'POST', body });
    } else if (photo === null && storedPhotoUrl) {
      await apiFetch(endpoint, { method: 'DELETE' });
    }
  }

  async function handleSubmit() {
    if (invalid || saving) return;
    setSaving(true);
    try {
      const saved = await apiFetch<{ measurement: { id: number } }>(
        isEdit ? `/api/calories/measurements/${measurement.id}` : '/api/calories/measurements',
        {
          method: isEdit ? 'PATCH' : 'POST',
          body: {
            typeKey: form.typeKey,
            value: Number(form.value),
            date: form.date,
            notes: form.notes || (isEdit ? null : undefined),
          },
        },
      );
      // The measurement is saved by now: a failed photo step (apiFetch shows its error) must not keep the modal
      // open, or saving again would log the measurement twice.
      await savePhoto(saved.measurement.id).catch(() => undefined);
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Edit Measurement' : 'Log Measurement'}
      onClose={onClose}
      formId={formId}
      submitLabel="Save"
      submitLoading={saving}
      submitDisabled={invalid}
      className="md:max-w-[380px]"
    >
      {/* A form so Enter saves; noValidate because the value's checks are the app's, not step="0.1". */}
      <form
        id={formId}
        noValidate
        onSubmit={e => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="flex flex-col gap-2.5"
      >
        <FieldCard label="Type *">
          <SearchableSelect
            options={typeOptions}
            value={form.typeKey || undefined}
            onChange={item => setForm(f => ({ ...f, typeKey: (item?.id as string) ?? '' }))}
            placeholder="Search types…"
            inputClassName="text-[13px]"
          />
        </FieldCard>

        <FieldCard label={`Value${selectedType ? ` (${selectedType.unit})` : ''} *`} error={errors.value}>
          <Input
            type="number"
            step="0.1"
            value={form.value}
            onChange={e => setForm(f => ({ ...f, value: e.target.value }))}
            placeholder="0"
            variant="ghost"
            autoFocus={!!defaultTypeKey}
            className="w-full text-[13px]"
          />
        </FieldCard>

        <div className="grid grid-cols-2 gap-2.5">
          <FieldCard label="Date *" error={errors.date}>
            <Input
              type="date"
              max={today}
              value={form.date}
              onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
              variant="ghost"
              className="w-full text-[13px]"
            />
          </FieldCard>
          <FieldCard label="Notes">
            <Input
              value={form.notes}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              placeholder="optional"
              variant="ghost"
              className="w-full text-[13px]"
            />
          </FieldCard>
        </div>

        <FieldCard label="Photo">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => void handlePhotoPicked(e.target.files?.[0])}
          />
          <div className="flex items-center gap-3 py-1">
            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- private, session-authenticated API image
              <img src={previewUrl} alt="Measurement photo" className="h-16 w-16 rounded-md object-cover" />
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={preparingPhoto}
              className="text-[13px] font-medium text-[var(--accent)] hover:underline disabled:opacity-50"
            >
              {preparingPhoto ? 'Preparing…' : previewUrl ? 'Replace' : 'Add photo'}
            </button>
            {previewUrl && (
              <button
                type="button"
                onClick={() => setPhoto(storedPhotoUrl ? null : undefined)}
                className="text-[13px] font-medium text-[var(--muted)] hover:text-[var(--red)]"
              >
                Remove
              </button>
            )}
          </div>
        </FieldCard>
      </form>
    </Modal>
  );
}
