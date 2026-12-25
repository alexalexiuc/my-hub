'use client';

import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/utils';
import { Button, Modal } from '@/components';
import { SpinnerIcon } from '@/components/icons';
import { RECEIPT_PHOTO_MAX_BYTES, ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptScanResult } from './ReceiptScanResult';
import type { FinishedReceiptScan, ReceiptScan } from './receipt-scan.schema';

const POLL_MS = 2000;
const GIVE_UP_MS = 120_000;

type ReceiptScanModalProps = { onClose: () => void };

type State =
  | { step: 'pick' }
  | { step: 'uploading' }
  | { step: 'reading'; id: string }
  | { step: 'done'; scan: FinishedReceiptScan }
  | { step: 'error'; message: string };

export function ReceiptScanModal({ onClose }: ReceiptScanModalProps) {
  const [state, setState] = useState<State>({ step: 'pick' });
  const [preview, setPreview] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scanId = state.step === 'reading' ? state.id : null;

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  useEffect(() => {
    if (!scanId) return;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function poll() {
      let scan: ReceiptScan | null = null;
      try {
        scan = await apiFetch<ReceiptScan>(`/api/finances/receipts/${scanId}`, { silentToast: true });
      } catch {
        // A dropped connection is common on a phone; keep asking until the time is up.
      }
      if (stopped) return;
      if (scan?.status === ReceiptScanStatuses.Done) return setState({ step: 'done', scan });
      if (scan?.status === ReceiptScanStatuses.Failed) {
        return setState({ step: 'error', message: 'The receipt could not be read. The photo is saved.' });
      }
      if (Date.now() - startedAt > GIVE_UP_MS) {
        return setState({ step: 'error', message: 'Reading takes longer than usual. The photo is saved.' });
      }
      timer = setTimeout(poll, POLL_MS);
    }
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [scanId]);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same photo can be picked again
    if (!file) return;
    if (file.size > RECEIPT_PHOTO_MAX_BYTES) return setState({ step: 'error', message: 'The photo is too large.' });
    setPreview(URL.createObjectURL(file));
    setState({ step: 'uploading' });
    const body = new FormData();
    body.append('photo', file);
    try {
      const { id } = await apiFetch<{ id: string }>('/api/finances/receipts', {
        method: 'POST',
        body,
        silentToast: true,
      });
      setState({ step: 'reading', id });
    } catch (err) {
      setState({ step: 'error', message: err instanceof Error ? err.message : 'The photo could not be sent.' });
    }
  }

  const busy = state.step === 'uploading' || state.step === 'reading';

  return (
    <Modal title="Scan receipt" onClose={onClose} className="md:max-w-[460px]">
      <div className="flex flex-col gap-4">
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Take a photo of the receipt"
          className="hidden"
          onChange={handleFile}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="Choose a photo of the receipt"
          className="hidden"
          onChange={handleFile}
        />

        {preview && state.step !== 'pick' && (
          // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, or a private per-user photo
          <img
            src={state.step === 'done' ? `/api/finances/receipts/${state.scan.id}/photo` : preview}
            onError={event => {
              // The trimmed copy is a nicety: fall back to the photo as it was taken.
              if (event.currentTarget.src !== preview) event.currentTarget.src = preview;
            }}
            alt="Your receipt"
            className="max-h-[220px] self-center rounded-[10px] border border-[var(--border)] object-contain"
          />
        )}

        {busy && (
          <div role="status" className="flex items-center justify-center gap-2 text-[13px] text-[var(--muted)]">
            <SpinnerIcon />
            {state.step === 'uploading' ? 'Sending the photo…' : 'Reading the receipt, about 10–20 seconds…'}
          </div>
        )}
        {state.step === 'error' && (
          <div role="alert" className="text-center text-[13px] text-[var(--red)]">
            {state.message}
          </div>
        )}
        {state.step === 'done' && <ReceiptScanResult scan={state.scan} />}

        {!busy && (
          <div className="flex justify-center gap-2">
            <Button variant="accent" onClick={() => cameraRef.current?.click()}>
              {state.step === 'pick' ? 'Take photo' : 'Scan another'}
            </Button>
            <Button variant="neutral" onClick={() => fileRef.current?.click()}>
              Choose photo
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
