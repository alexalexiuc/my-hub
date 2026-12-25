import { photoVersion } from './receipt-scan.utils';

type ReceiptPhotosProps = {
  urls: string[];
  /** Shown when the only photo does not load. */
  fallback?: string | null;
};

export const receiptPhotoUrls = (scan: { id: string; photos: number; photo?: string }) =>
  Array.from(
    { length: scan.photos },
    (_, i) => `/api/finances/receipts/${scan.id}/photo/${i + 1}${photoVersion(scan)}`,
  );

/** A receipt's photos side by side: several for a long receipt. */
export function ReceiptPhotos({ urls, fallback }: ReceiptPhotosProps) {
  if (urls.length === 0) return null;
  return (
    <div className="flex justify-center-safe gap-2 overflow-x-auto">
      {urls.map((url, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, or a private per-user photo
        <img
          key={url}
          src={url}
          onError={event => {
            // The trimmed copy is a nicety: fall back to the photo as it was taken.
            if (urls.length === 1 && fallback && event.currentTarget.src !== fallback) {
              event.currentTarget.src = fallback;
            }
          }}
          alt={urls.length === 1 ? 'Your receipt' : `Your receipt, part ${i + 1}`}
          className="max-h-[220px] shrink-0 rounded-[10px] border border-[var(--border)] object-contain"
        />
      ))}
    </div>
  );
}
