'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { usePortalTheme } from '@/hooks/usePortalTheme';
import { useCloseOnBackButton } from '@/hooks/useCloseOnBackButton';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { XOutlineIcon } from '@/components/icons/XOutlineIcon';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type ModalProps = {
  /** Called by every close gesture; return `false` when the modal stays open (e.g. it asks "Discard?" first). */
  onClose: () => void | boolean;
  title: string;
  children: React.ReactNode;
  /** Tailwind class to constrain max-width on desktop, e.g. "md:max-w-[420px]" */
  className?: string;
  /**
   * When true (default), wraps children in an overflow-y-auto scrollable area with padding.
   * Set to false when children manage their own scroll layout.
   */
  scrollable?: boolean;
  /** When provided, renders a Cancel + Submit footer. */
  onSubmit?: () => void;
  /**
   * The id of the `<form>` inside the modal. Its Submit becomes that form's submit button, so Enter
   * in a field submits too, through the form's own handler — pass it instead of `onSubmit`.
   */
  formId?: string;
  submitLabel?: string;
  submitDisabled?: boolean;
  submitLoading?: boolean;
};

/**
 * Responsive modal wrapper.
 * - Mobile (<md): full-screen with header (close button + title), scrollable body, and optional pinned footer.
 * - Desktop (≥md): centred overlay card with backdrop click-to-close and optional inline footer.
 * Locks body scroll while open. A labelled `role="dialog"`: Escape closes it, Tab stays inside
 * it, and focus returns to the opener on close.
 * On mobile the modal always fills the full screen; the keyboard overlays the content and the
 * user scrolls as needed. No viewport-resize tracking — it caused jumpy layout on Android.
 */
export function Modal({
  onClose,
  title,
  children,
  className,
  scrollable = true,
  onSubmit,
  formId,
  submitLabel = 'Save',
  submitDisabled,
  submitLoading,
}: ModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hasFooter = !!onSubmit || !!formId;
  // The footer sits outside the form: `form` ties the button to it, so the form's handler runs.
  const submitProps = formId
    ? ({ type: 'submit', form: formId } as const)
    : ({ type: 'button', onClick: onSubmit } as const);
  const [themeAnchorRef, themeClassName] = usePortalTheme();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isTopOverlay = useCloseOnBackButton(onClose);

  /*
   * Escape closes the topmost overlay only, by the same stack the back button uses. Listened for
   * on `window`, after `document`, so a dropdown or popover inside the modal that consumes Escape
   * (and marks it `defaultPrevented`) closes itself without taking the whole form with it.
   */
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !isTopOverlay()) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isTopOverlay]);

  // Focus moves into the dialog on open (unless a field inside already took it with autoFocus)
  // and goes back to whatever opened it on close, so a keyboard user isn't left on the page behind.
  // The opener is read during the first render: by the time effects run, a child's autoFocus has
  // already moved focus into the dialog.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement)));
  useEffect(() => {
    const dialog = containerRef.current;
    const frame = requestAnimationFrame(() => {
      if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      // Only once the dialog has really gone: development StrictMode runs this cleanup straight
      // after mount, and focusing the opener then pulled focus off the autofocused field.
      queueMicrotask(() => {
        if (!dialog?.isConnected && opener?.isConnected) opener.focus({ preventScroll: true });
      });
    };
  }, [opener]);

  /** Keeps Tab inside the dialog: from the last control it wraps to the first, and back. */
  function trapTab(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab' || !containerRef.current) return;
    const focusable = [...containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      el => el.getClientRects().length > 0,
    );
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === containerRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handle = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') {
        setTimeout(() => t.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 300);
      }
    };
    el.addEventListener('focusin', handle);
    return () => el.removeEventListener('focusin', handle);
  }, []);

  /*
   * Portaled to `document.body` rather than rendered in place. A modal opened from inside a
   * faded or transformed subtree inherits it — the weekly menu dims future day cards with
   * `opacity-50`, and CSS opacity applies to the whole subtree with no way for a child to opt
   * out, so editing a future meal showed a half-transparent dialog. `position: fixed` has the
   * same problem with an ancestor `transform`. Escaping to the body puts the overlay where it
   * belongs and makes it immune to whatever renders it.
   *
   * `usePortalTheme` carries the `*-theme` class across, since the CSS custom properties are
   * scoped to that wrapper and would otherwise be missing at the body level.
   */
  return (
    <>
      {/* Stays in the tree so the theme hook can find the `*-theme` ancestor to copy across. */}
      <span ref={themeAnchorRef} aria-hidden="true" className="hidden" />
      {createPortal(
        <div
          ref={containerRef}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          tabIndex={-1}
          onKeyDown={trapTab}
          className={cn(
            themeClassName,
            'modal-shell fixed inset-x-0 top-0 h-dvh z-1000 flex flex-col bg-[var(--card)] outline-hidden md:inset-0 md:h-auto md:items-center md:justify-center md:bg-[var(--overlay)] md:p-4',
          )}
        >
          {/* Desktop backdrop — absolute so it doesn't affect flex layout */}
          <div data-layout="desktop" className="absolute inset-0 hidden md:block" onClick={onClose} />

          {/* Mobile header */}
          <div
            data-layout="mobile"
            className="flex shrink-0 items-center border-b border-[var(--border)] px-4 py-4 md:hidden"
          >
            <IconButton
              variant="ghost"
              label="Close"
              icon={<XOutlineIcon className="size-7" />}
              onClick={onClose}
              className="text-[var(--muted)] hover:bg-[var(--card2)] hover:text-[var(--accent)]"
            />
            <h2 className="flex-1 text-center text-base font-bold text-[var(--text)]">{title}</h2>
            <div className="h-8 w-8" />
          </div>

          {/* Content — full-height on mobile, constrained card on desktop */}
          <div
            className={cn(
              'modal-card relative flex-1 bg-[var(--card)]',
              // Cards inside bleed by exactly this padding on phones.
              scrollable ? 'overflow-y-auto p-4 [--page-gutter:1rem]' : 'flex flex-col',
              'md:flex-none md:w-full md:max-h-[90vh] md:overflow-y-auto md:rounded-[14px] md:border md:border-[var(--border)] md:p-5',
              className,
            )}
          >
            {/* Desktop title */}
            <div data-layout="desktop" className="mb-4 hidden text-base font-bold text-[var(--text)] md:block">
              <div className="flex items-center justify-between">
                <h2>{title}</h2>
                <IconButton
                  variant="ghost"
                  label="Close"
                  icon={<XOutlineIcon className="size-6" />}
                  onClick={onClose}
                  className="text-[var(--muted)] hover:bg-[var(--card2)] hover:text-[var(--accent)]"
                />
              </div>
            </div>
            {children}
            {/* Desktop footer — inside scrollable card, after content */}
            {hasFooter && (
              <div data-layout="desktop" className="mt-4 hidden gap-2 md:flex">
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  className="flex-1 py-2.5 text-[13px] font-semibold hover:border-[var(--red)] hover:text-[var(--red)]"
                  onClick={onClose}
                >
                  Cancel
                </Button>
                <Button
                  {...submitProps}
                  size="sm"
                  variant="accent"
                  className="flex-2 py-2.5 text-[13px]"
                  disabled={submitDisabled}
                  loading={submitLoading}
                >
                  {submitLabel}
                </Button>
              </div>
            )}
          </div>

          {/* Mobile footer — pinned at bottom of full-screen, outside scrollable area */}
          {hasFooter && (
            <div data-layout="mobile" className="flex shrink-0 gap-2 border-t border-[var(--border)] p-2 md:hidden">
              <Button
                type="button"
                variant="neutral"
                size="sm"
                className="flex-1 py-2.5 text-[13px] font-semibold hover:border-[var(--red)] hover:text-[var(--red)]"
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                {...submitProps}
                variant="accent"
                size="sm"
                className="flex-2 py-2.5 text-[13px]"
                disabled={submitDisabled}
                loading={submitLoading}
              >
                {submitLabel}
              </Button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
