'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/utils';
import { Button, Modal } from '@/components';
import {
  CameraOutlineIcon,
  CheckOutlineIcon,
  PlusOutlineIcon,
  ReceiptOutlineIcon,
  SpinnerIcon,
} from '@/components/icons';
import { RECEIPT_MAX_PHOTOS, ReceiptScanStatuses } from '@my-hub/shared/constants';
import { ReceiptActionRow } from './ReceiptActionRow';
import { ReceiptCameraBar } from './ReceiptCameraBar';
import { ReceiptDiscardButton } from './ReceiptDiscardButton';
import { ReceiptScanFrame } from './ReceiptScanFrame';
import { ReceiptScanResult } from './ReceiptScanResult';
import { RECEIPT_SCANNED_EVENT } from './receiptScanEvents';
import { photoErrorMessage, sendReceiptPhoto } from './sendReceiptPhoto';
import type { FinishedReceiptScan, ReceiptScan } from './receipt-scan.schema';

const POLL_MS = 2000;
const GIVE_UP_MS = 120_000;
const LATER = 'Receipt saved and approved by default. You can review it later under Receipts.';
const API = '/api/finances/receipts';
const HISTORY_PATH = '/finances/receipts';

type ReceiptScanModalProps = { onClose: () => void };

type State =
  /** `sent`: how many receipts were just sent together. */
  | { step: 'pick'; sent?: number }
  | { step: 'uploading'; n: number; of: number }
  | { step: 'reading'; id: string; photos: number }
  | { step: 'done'; scan: FinishedReceiptScan }
  /** `id`: the photo was saved all the same. */
  | { step: 'error'; message: string; id?: string };

/**
 * On a phone the camera opens at once. Once the photo is sent the user is done: reading goes on without the window, and
 * the receipt is on the receipts page later. Whoever stays sees the result here. Several chosen photos are separate receipts; a receipt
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
    const id = scanId;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function poll() {
      let scan: ReceiptScan | null = null;
      try {
        scan = await apiFetch<ReceiptScan>(`${API}/${id}`, { silentToast: true });
      } catch {
        // A dropped connection is common on a phone; keep asking until the time is up.
      }
      if (stopped) return;
      if (scan?.status === ReceiptScanStatuses.Done) return setState({ step: 'done', scan });
      if (scan?.status === ReceiptScanStatuses.Failed) {
        return setState({ step: 'error', id, message: 'The receipt could not be read. The photo is saved.' });
      }
      if (Date.now() - startedAt > GIVE_UP_MS) {
        return setState({ step: 'error', id, message: 'Reading takes longer than usual. The photo is saved.' });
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
        ids.push(await sendReceiptPhoto(API, file));
      } catch (err) {
        errors.push(photoErrorMessage(err));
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
      await sendReceiptPhoto(`${API}/${current.id}/parts`, file);
      if (closed.current) toast.success(LATER);
      else setState({ step: 'reading', id: current.id, photos: current.photos + 1 });
    } catch (err) {
      const message = `This part was not added: ${photoErrorMessage(err)}`;
      if (closed.current) toast.error(message);
      else setState({ step: 'error', message, id: current.id });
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

  function showChange(scan: FinishedReceiptScan) {
    setState({ step: 'done', scan });
    window.dispatchEvent(new Event(RECEIPT_SCANNED_EVENT)); // a list behind this window
  }

  const { step } = state;
  const uploading = step === 'uploading';
  /** The receipt on screen, which can still get another part. */
  const current = state.step === 'reading' ? state : state.step === 'done' ? state.scan : null;
  const savedId = state.step === 'error' ? state.id : current?.id;
  /** The photo is taken, so closing is the likely next step; the camera is the main button before that. */
  const taken = uploading || !!current || (state.step === 'pick' && !!state.sent);

  return (
    <Modal
      title={step === 'done' ? 'Receipt' : 'Scan receipt'}
      onClose={close}
      scrollable={false}
      className="min-h-0 md:max-w-[460px]"
    >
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

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 md:flex-none md:overflow-visible md:p-0 md:pb-5">
        {state.step === 'done' ? (
          <ReceiptScanResult key={state.scan.id} scan={state.scan} onChanged={showChange} fallback={preview} />
        ) : (
          <ReceiptScanFrame photo={step === 'pick' ? null : preview} scanning={step === 'reading'}>
            {step === 'pick' && !taken && (
              <>
                <ReceiptOutlineIcon className="mx-auto size-14 text-[var(--subtle)]" />
                <p className="mt-3 text-lg font-semibold text-[var(--text)]">Lay the receipt flat</p>
                <p className="mt-1 text-[13px] text-balance text-[var(--muted)]">
                  Keep the QR code in the picture if there is one: the numbers are then exact.
                </p>
              </>
            )}
            {step === 'pick' && taken && <CheckOutlineIcon className="mx-auto size-16 text-[var(--green)]" />}
          </ReceiptScanFrame>
        )}

        {state.step === 'uploading' && (
          <div role="status" className="flex items-center justify-center gap-2 text-sm text-[var(--muted)]">
            <SpinnerIcon />
            {state.of === 1 ? 'Sending the photo…' : `Sending photo ${state.n} of ${state.of}…`}
          </div>
        )}
        {state.step === 'reading' && (
          <div role="status" className="text-center">
            <div className="flex items-center justify-center gap-1.5 text-lg font-semibold text-[var(--text)]">
              <CheckOutlineIcon className="size-5 text-[var(--green)]" />
              Saved
            </div>
            <div className="text-[13px] text-[var(--muted)]">It is read in the background. You don’t have to wait.</div>
          </div>
        )}
        {state.step === 'pick' && state.sent && (
          <div role="status" className="text-center">
            <div className="text-lg font-semibold text-[var(--text)]">{state.sent} receipts saved</div>
            <div className="text-[13px] text-[var(--muted)]">
              They are read in the background. You don’t have to wait.
            </div>
          </div>
        )}
        {state.step === 'error' && (
          <div role="alert" className="text-center text-sm text-[var(--red)]">
            {state.message}
          </div>
        )}
        {current && current.photos < RECEIPT_MAX_PHOTOS && (
          <ReceiptActionRow
            icon={<PlusOutlineIcon />}
            title="Add another part"
            hint="For a receipt too long for one photo"
            onClick={() => partRef.current?.click()}
          />
        )}
        {savedId && (
          <div className="flex justify-center">
            <ReceiptDiscardButton
              key={savedId}
              id={savedId}
              scan={state.step === 'done' ? state.scan : undefined}
              onDiscarded={() => setState({ step: 'pick' })}
            />
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--border)] bg-[var(--shell)] px-4 pt-3.5 pb-6 md:sticky md:-bottom-5 md:-mx-5 md:-mb-5 md:pb-4">
        {taken ? (
          <div className="flex items-center gap-3">
            <Button
              variant="accent"
              disabled={uploading}
              onClick={close}
              className="h-[54px] flex-1 rounded-2xl text-[17px] font-bold"
            >
              Done
            </Button>
            <button
              type="button"
              aria-label="Next receipt"
              title="Next receipt"
              disabled={uploading}
              onClick={() => cameraRef.current?.click()}
              className="flex size-[54px] shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-[var(--accent)] text-[var(--accent)] transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CameraOutlineIcon className="size-6" />
            </button>
          </div>
        ) : (
          <ReceiptCameraBar
            onTakePhoto={() => cameraRef.current?.click()}
            onChoosePhotos={() => fileRef.current?.click()}
            onSeeAll={seeAll}
          />
        )}
      </div>
    </Modal>
  );
}
