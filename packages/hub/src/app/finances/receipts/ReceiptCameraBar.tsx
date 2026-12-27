import type { ReactNode } from 'react';
import { CameraOutlineIcon, ImageOutlineIcon, ReceiptOutlineIcon } from '@/components/icons';
import { photoVersion } from './receipt-scan.utils';
import { useReceiptScans } from './useReceiptScans';

type ReceiptCameraBarProps = {
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
  onSeeAll: () => void;
};

type SideButtonProps = { label: string; onClick: () => void; children: ReactNode };

function SideButton({ label, onClick, children }: SideButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-16 cursor-pointer flex-col items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
    >
      <span className="flex size-[50px] items-center justify-center overflow-hidden rounded-[14px] bg-[var(--card3)] text-[var(--text)]">
        {children}
      </span>
      {label}
    </button>
  );
}

/** The buttons of a camera app: the gallery, the round shutter, and the last receipt, which opens all of them. */
export function ReceiptCameraBar({ onTakePhoto, onChoosePhotos, onSeeAll }: ReceiptCameraBarProps) {
  const { scans } = useReceiptScans();
  const last = scans?.[0];

  return (
    <div className="flex items-center justify-between px-6">
      <SideButton label="Gallery" onClick={onChoosePhotos}>
        <ImageOutlineIcon className="size-6" />
      </SideButton>
      <button
        type="button"
        aria-label="Take photo"
        onClick={onTakePhoto}
        className="size-[84px] cursor-pointer rounded-full border-4 border-[var(--text)] p-1 transition active:scale-95"
      >
        <span className="flex size-full items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
          <CameraOutlineIcon className="size-8" />
        </span>
      </button>
      <SideButton label="Receipts" onClick={onSeeAll}>
        {last ? (
          // eslint-disable-next-line @next/next/no-img-element -- a private per-user photo
          <img
            src={`/api/finances/receipts/${last.id}/thumb${photoVersion(last)}`}
            alt=""
            className="size-full object-cover"
          />
        ) : (
          <ReceiptOutlineIcon className="size-6" />
        )}
      </SideButton>
    </div>
  );
}
