import { useState } from 'react';
import { photoVersion } from './receipt-scan.utils';

type ReceiptPhotosProps = {
  urls: string[];
  /** Shown when the only photo does not load. */
  fallback?: string | null;
  /** Shows the photos large at once, not as a small picture that opens. */
  startOpen?: boolean;
};

export const receiptPhotoUrls = (scan: { id: string; photos: number; photo?: string }) =>
  Array.from(
    { length: scan.photos },
    (_, i) => `/api/finances/receipts/${scan.id}/photo/${i + 1}${photoVersion(scan)}`,
  );

/** A receipt's photos: a small picture that opens to all of them side by side (several for a long receipt). */
export function ReceiptPhotos({ urls, fallback, startOpen = false }: ReceiptPhotosProps) {
  const [open, setOpen] = useState(startOpen);
  if (urls.length === 0) return null;

  const picture = (url: string, i: number, className: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- a private per-user photo, or a local blob URL
    <img
      key={url}
      src={url}
      onError={event => {
        // The trimmed copy is a nicety: fall back to the photo as it was taken.
        if (urls.length === 1 && fallback && event.currentTarget.src !== fallback) event.currentTarget.src = fallback;
      }}
      alt={urls.length === 1 ? 'Your receipt' : `Your receipt, part ${i + 1}`}
      className={className}
    />
  );

  if (!open) {
    return (
      <button
        type="button"
        aria-label="Show the photo"
        onClick={() => setOpen(true)}
        className="relative h-[84px] w-[66px] shrink-0 cursor-pointer overflow-hidden rounded-[10px] bg-[var(--border)]"
      >
        {urls.slice(0, 1).map((url, i) => picture(url, i, 'size-full object-cover object-top'))}
        {urls.length > 1 && (
          <span className="absolute right-1 bottom-1 rounded-md bg-[var(--bg)] px-1.5 text-[11px] font-semibold text-[var(--text)]">
            {urls.length}
          </span>
        )}
      </button>
    );
  }
  const photos = (
    <span className="flex justify-center-safe gap-2 overflow-x-auto">
      {urls.map((url, i) =>
        picture(url, i, 'max-h-[60vh] shrink-0 rounded-[10px] border border-[var(--border)] object-contain'),
      )}
    </span>
  );
  if (startOpen) return photos;
  return (
    <button
      type="button"
      aria-label="Make the photo small"
      onClick={() => setOpen(false)}
      className="w-full cursor-pointer"
    >
      {photos}
    </button>
  );
}
