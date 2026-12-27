import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ReceiptScanFrameProps = {
  /** The photo inside the frame; without one the children are shown. */
  photo?: string | null;
  /** Moves a line over the photo. */
  scanning?: boolean;
  children?: ReactNode;
};

const CORNERS = [
  'top-0 left-0 rounded-tl-[18px] border-t-4 border-l-4',
  'top-0 right-0 rounded-tr-[18px] border-t-4 border-r-4',
  'bottom-0 left-0 rounded-bl-[18px] border-b-4 border-l-4',
  'bottom-0 right-0 rounded-br-[18px] border-b-4 border-r-4',
];

/** The four corners of a viewfinder around the photo, or around a hint before there is one. */
export function ReceiptScanFrame({ photo, scanning = false, children }: ReceiptScanFrameProps) {
  return (
    <div className="relative mx-4 flex min-h-[220px] flex-1 items-center justify-center md:h-[380px] md:flex-none">
      {CORNERS.map(corner => (
        <span key={corner} aria-hidden="true" className={cn('absolute size-11 border-[var(--accent)]', corner)} />
      ))}
      {photo ? (
        <div className="absolute inset-4 flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL */}
          <img src={photo} alt="Your receipt" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      ) : (
        <div className="px-6 text-center">{children}</div>
      )}
      {scanning && (
        <span
          aria-hidden="true"
          className="absolute inset-x-3 top-1/2 h-[3px] rounded-full bg-[var(--accent)] shadow-[0_0_26px_9px_var(--accent-shadow)] motion-safe:animate-[scanLine_1.8s_ease-in-out_infinite_alternate]"
        />
      )}
    </div>
  );
}
