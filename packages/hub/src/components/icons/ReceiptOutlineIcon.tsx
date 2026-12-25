import { cn } from '@/lib/utils';

type ReceiptOutlineIconProps = { className?: string };

export function ReceiptOutlineIcon({ className }: ReceiptOutlineIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('size-4', className)}
    >
      <path d="M5 3v18l2.3-1.5L9.7 21l2.3-1.5 2.3 1.5 2.4-1.5L19 21V3l-2.3 1.5L14.3 3 12 4.5 9.7 3 7.3 4.5 5 3Z" />
      <path d="M9 9h6M9 13h6" />
    </svg>
  );
}
