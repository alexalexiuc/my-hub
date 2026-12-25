'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/utils';
import { Button, Modal } from '@/components';
import { SpinnerIcon } from '@/components/icons';
import { RECEIPT_PHOTO_MAX_BYTES, ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptScanResult } from './ReceiptScanResult';
import { RecentReceiptScans } from './RecentReceiptScans';
import type { FinishedReceiptScan, ReceiptScan } from './receipt-scan.schema';

const POLL_MS = 2000;
const GIVE_UP_MS = 120_000;
const LATER = 'Receipt saved and approved by default. You can review it later under Scan receipt.';

type ReceiptScanModalProps = { onClose: () => void };

type State =
  | { step: 'pick' }
  | { step: 'uploading' }
  | { step: 'reading'; id: string }
  | { step: 'done'; scan: FinishedReceiptScan }
  | { step: 'error'; message: string };

/**
 * On a phone the camera opens at once. Once the photo is sent the user can wait for the result or leave: reading goes on
 * without the window, and the receipt is in the recent list later.
 */
export function ReceiptScanModal({ onClose }: ReceiptScanModalProps) {
  const [state, setState] = useState<State>({ step: 'pick' });
  const [preview, setPreview] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraOpened = useRef(false);
  const closed = useRef(false);
  const scanId = state.step === 'reading' ? state.id : null;

  useEffect(() => {
    closed.current = false;
    // On a computer this would be a file dialog nobody asked for.
    if (!cameraOpened.current && window.matchMedia?.('(pointer: coarse)').matches) cameraRef.current?.click();
    cameraOpened.current = true;
    return () => {
      closed.current = true;
    };
  }, []);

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
      if (closed.current) toast.success(LATER);
      else setState({ step: 'reading', id });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The photo could not be sent.';
      if (closed.current) toast.error(`The receipt was not saved: ${message}`);
      else setState({ step: 'error', message });
    }
  }

  function close() {
    if (state.step === 'reading') toast.success(LATER);
    onClose();
  }

  function openRecent(scan: FinishedReceiptScan) {
    setPreview(null);
    setState({ step: 'done', scan });
  }

  const busy = state.step === 'uploading' || state.step === 'reading';

  const photo =
    state.step === 'pick' ? null : state.step === 'done' ? `/api/finances/receipts/${state.scan.id}/photo` : preview;

  return (
    <Modal title="Scan receipt" onClose={close} className="md:max-w-[460px]">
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

        {photo && (
          // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, or a private per-user photo
          <img
            key={photo}
            src={photo}
            onError={event => {
              // The trimmed copy is a nicety: fall back to the photo as it was taken.
              if (preview && event.currentTarget.src !== preview) event.currentTarget.src = preview;
            }}
            alt="Your receipt"
            className="max-h-[220px] self-center rounded-[10px] border border-[var(--border)] object-contain"
          />
        )}

        {busy && (
          <div role="status" className="flex items-center justify-center gap-2 text-[13px] text-[var(--muted)]">
            <SpinnerIcon />
            {state.step === 'uploading' ? 'Sending the photo…' : 'Saved. Reading the receipt, about 10–20 seconds…'}
          </div>
        )}
        {state.step === 'reading' && (
          <div className="flex flex-col items-center gap-2 text-center text-[13px] text-[var(--muted)]">
            You don’t have to wait: it is approved by default, and you can review it later.
            <Button variant="neutral" onClick={close}>
              Review later
            </Button>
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
            {state.step !== 'pick' && (
              <Button variant="neutral" onClick={() => setState({ step: 'pick' })}>
                Recent
              </Button>
            )}
          </div>
        )}
        {state.step === 'pick' && <RecentReceiptScans onOpen={openRecent} />}
      </div>
    </Modal>
  );
}
