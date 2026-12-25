'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/utils';
import { Button, Modal } from '@/components';
import { SpinnerIcon } from '@/components/icons';
import { RECEIPT_MAX_PHOTOS, RECEIPT_PHOTO_MAX_BYTES, ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptPayment } from './ReceiptPayment';
import { ReceiptPhotos, receiptPhotoUrls } from './ReceiptPhotos';
import { ReceiptScanResult } from './ReceiptScanResult';
import { RecentReceiptScans } from './RecentReceiptScans';
import { RECEIPT_SCANNED_EVENT } from './receiptScanEvents';
import type { FinishedReceiptScan, ReceiptScan } from './receipt-scan.schema';

const POLL_MS = 2000;
const GIVE_UP_MS = 120_000;
const LATER = 'Receipt saved and approved by default. You can review it later under Scan receipt.';
const API = '/api/finances/receipts';
const HISTORY_PATH = '/finances/receipts';

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'The photo could not be sent.');

/** Returns the scan's id. */
async function send(url: string, file: File): Promise<string> {
  if (file.size > RECEIPT_PHOTO_MAX_BYTES) throw new Error('The photo is too large.');
  const body = new FormData();
  body.append('photo', file);
  const { id } = await apiFetch<{ id: string }>(url, { method: 'POST', body, silentToast: true });
  window.dispatchEvent(new Event(RECEIPT_SCANNED_EVENT));
  return id;
}

type ReceiptScanModalProps = { onClose: () => void };

type State =
  /** `sent`: how many receipts were just sent together. */
  | { step: 'pick'; sent?: number }
  | { step: 'uploading'; n: number; of: number }
  | { step: 'reading'; id: string; photos: number }
  | { step: 'done'; scan: FinishedReceiptScan }
  | { step: 'error'; message: string };

/**
 * On a phone the camera opens at once. Once the photo is sent the user can wait for the result or leave: reading goes on
 * without the window, and the receipt is in the recent list later. Several chosen photos are separate receipts; a receipt
 * too long for one photo gets the other parts added to it.
 */
export function ReceiptScanModal({ onClose }: ReceiptScanModalProps) {
  const [state, setState] = useState<State>({ step: 'pick' });
  const [preview, setPreview] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const partRef = useRef<HTMLInputElement>(null);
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
        scan = await apiFetch<ReceiptScan>(`${API}/${scanId}`, { silentToast: true });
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

  async function handleReceipts(event: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = ''; // so the same photo can be picked again
    if (!files[0]) return;
    setPreview(files.length === 1 ? URL.createObjectURL(files[0]) : null);
    const ids: string[] = [];
    const errors: string[] = [];
    for (const [i, file] of files.entries()) {
      if (!closed.current) setState({ step: 'uploading', n: i + 1, of: files.length });
      try {
        ids.push(await send(API, file));
      } catch (err) {
        errors.push(messageOf(err));
      }
    }
    const problem =
      files.length === 1 ? errors[0] : `${errors.length} of ${files.length} photos were not sent. ${errors[0]}`;
    if (closed.current) {
      if (errors.length > 0) toast.error(`Not saved: ${problem}`);
      else toast.success(files.length === 1 ? LATER : `${files.length} receipts saved and approved by default.`);
      return;
    }
    if (errors.length > 0 && problem) setState({ step: 'error', message: problem });
    else if (files.length === 1 && ids[0]) setState({ step: 'reading', id: ids[0], photos: 1 });
    else setState({ step: 'pick', sent: ids.length });
  }

  async function handlePart(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !current) return;
    setPreview(URL.createObjectURL(file));
    setState({ step: 'uploading', n: 1, of: 1 });
    try {
      await send(`${API}/${current.id}/parts`, file);
      if (closed.current) toast.success(LATER);
      else setState({ step: 'reading', id: current.id, photos: current.photos + 1 });
    } catch (err) {
      const message = `This part was not added: ${messageOf(err)}`;
      if (closed.current) toast.error(message);
      else setState({ step: 'error', message });
    }
  }

  function close() {
    if (state.step === 'reading') toast.success(LATER);
    onClose();
  }

  function seeAll() {
    if (window.location.pathname === HISTORY_PATH) return close();
    // A full page load: a closing window steps back in the history, which would undo an in-app navigation.
    window.location.assign(HISTORY_PATH);
  }

  function openRecent(scan: FinishedReceiptScan) {
    setPreview(null);
    setState({ step: 'done', scan });
  }

  const uploading = state.step === 'uploading';
  /** Nothing left to wait for: closing is the likely next step. */
  const finished = state.step === 'done' || (state.step === 'pick' && !!state.sent);
  /** The receipt on screen, which can still get another part. */
  const current = state.step === 'reading' ? state : state.step === 'done' ? state.scan : null;
  const photos =
    state.step === 'done' ? receiptPhotoUrls(state.scan) : state.step !== 'pick' && preview ? [preview] : [];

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
          onChange={handleReceipts}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          aria-label="Choose photos of receipts"
          className="hidden"
          onChange={handleReceipts}
        />
        <input
          ref={partRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Take a photo of another part of this receipt"
          className="hidden"
          onChange={handlePart}
        />

        <ReceiptPhotos urls={photos} fallback={preview} />

        {(uploading || state.step === 'reading') && (
          <div role="status" className="flex items-center justify-center gap-2 text-[13px] text-[var(--muted)]">
            <SpinnerIcon />
            {state.step === 'reading'
              ? `Saved. Reading the receipt, ${state.photos > 1 ? 'up to a minute' : 'about 10–20 seconds'}…`
              : state.of === 1
                ? 'Sending the photo…'
                : `Sending photo ${state.n} of ${state.of}…`}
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
        {state.step === 'pick' && state.sent && (
          <div role="status" className="text-center text-[13px] text-[var(--muted)]">
            {state.sent} receipts saved. You don’t have to wait: they are approved by default, and you can review them
            later.
          </div>
        )}
        {state.step === 'done' && (
          <>
            <ReceiptScanResult scan={state.scan} />
            <ReceiptPayment
              key={state.scan.id}
              scan={state.scan}
              onChanged={scan => {
                setState({ step: 'done', scan });
                window.dispatchEvent(new Event(RECEIPT_SCANNED_EVENT)); // a list behind this window
              }}
            />
          </>
        )}

        {finished && (
          <Button variant="accent" onClick={close} className="w-full">
            Done
          </Button>
        )}
        {!uploading && (
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant={finished ? 'neutral' : 'accent'} onClick={() => cameraRef.current?.click()}>
              {state.step === 'pick' ? 'Take photo' : 'Next receipt'}
            </Button>
            {current && current.photos < RECEIPT_MAX_PHOTOS && (
              <Button variant="neutral" onClick={() => partRef.current?.click()}>
                Add another part
              </Button>
            )}
            {!current && (
              <Button variant="neutral" onClick={() => fileRef.current?.click()}>
                Choose photos
              </Button>
            )}
            {state.step !== 'pick' && (
              <Button variant="neutral" onClick={() => setState({ step: 'pick' })}>
                Recent
              </Button>
            )}
          </div>
        )}
        {state.step === 'pick' && <RecentReceiptScans onOpen={openRecent} onSeeAll={seeAll} />}
      </div>
    </Modal>
  );
}
