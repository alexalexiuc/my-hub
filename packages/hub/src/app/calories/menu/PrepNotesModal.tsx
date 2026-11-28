'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { Modal, Input, Textarea } from '@/components';
import { UpdateMenuDetailsSchema, UpdateMenuDetailsResponseSchema } from '@/app/api/calories/menu/menu.schemas';

type PrepNotesModalProps = {
  menuId: string;
  title: string | null;
  notes: string | null;
  onUpdated: (meta: { title: string | null; notes: string | null }) => void;
  onClose: () => void;
};

/** Title + prep-notes editor, opened from the header's "Prep notes" button. Pre-filled from the
 * current values, so opening it already doubles as the read view. */
export function PrepNotesModal({ menuId, title, notes, onUpdated, onClose }: PrepNotesModalProps) {
  const [draftTitle, setDraftTitle] = useState(title ?? '');
  const [draftNotes, setDraftNotes] = useState(notes ?? '');
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      // Empty input clears the field rather than storing "", so the read side only ever has to
      // handle null — same convention the MCP tools use.
      const data = await apiFetch(`/api/calories/menu/${menuId}/details`, {
        method: 'PATCH',
        body: { title: draftTitle.trim() || null, notes: draftNotes.trim() || null },
        bodySchema: UpdateMenuDetailsSchema,
        responseSchema: UpdateMenuDetailsResponseSchema,
      });
      onUpdated({ title: data.menu.title, notes: data.menu.notes });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  // Light chrome: an underline for the title and a hairline border for the notes, enough to read
  // as editable without the full `.input` box. `scrollable={false}` gives
  // the content area `flex flex-col` (Modal's default `scrollable` path is block-flow, not flex,
  // so a growing child wouldn't have anything to grow against) — the notes field then fills the
  // remaining height itself via `flex-1` instead of sitting in a small fixed-height scroll box
  // above a lot of empty modal.
  return (
    <Modal
      title="Prep notes"
      onClose={onClose}
      onSubmit={() => void save()}
      submitLabel="Save"
      submitLoading={saving}
      scrollable={false}
      className="md:h-[600px] md:max-w-sm"
    >
      {/* Each field gets a visible label and a hairline underline: with neither, the two looked like
          static text and nothing said they could be edited, or what they were. */}
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        <label htmlFor="prep-notes-title" className="text-xs font-medium text-[var(--muted)]">
          Menu title
        </label>
        <Input
          id="prep-notes-title"
          value={draftTitle}
          onChange={e => setDraftTitle(e.target.value)}
          placeholder="e.g. High protein week"
          className="-mt-2 border-0 border-b border-[var(--border)] bg-transparent p-0 pb-1 text-lg font-bold shadow-none focus:border-[var(--accent)] focus:ring-0"
        />
        <label htmlFor="prep-notes-body" className="text-xs font-medium text-[var(--muted)]">
          Prep notes
        </label>
        <Textarea
          id="prep-notes-body"
          value={draftNotes}
          onChange={e => setDraftNotes(e.target.value)}
          placeholder={
            'Prep notes — what to cook ahead and when.\nSunday: roast 1 kg chicken → Mon lunch + Thu dinner.'
          }
          className="-mt-2 flex-1 resize-none rounded-md border border-[var(--border)] bg-transparent p-2 text-sm shadow-none focus:border-[var(--accent)] focus:ring-0"
        />
      </div>
    </Modal>
  );
}
