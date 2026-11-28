import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

describe('Modal', () => {
  let historyBackSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // useCloseOnBackButton's popstate listener is a permanent module-level singleton. Real
    // history.back() fires popstate asynchronously, so without mocking it synchronously here,
    // an un-unmounted Modal from an earlier test in this file (auto-unmounted later by the
    // global afterEach(cleanup)) can leak a stray real back-navigation into a later test.
    historyBackSpy = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => window.dispatchEvent(new PopStateEvent('popstate')));
  });

  afterEach(async () => {
    // Unmount here, before restoring the spy: the global afterEach(cleanup) in vitest.setup.ts
    // runs in an outer scope and tears down *after* this one, so restoring first would let an
    // unmounting Modal's history.back() call hit the real (async) implementation and leak a
    // stray back-navigation into a later test. The hook releases its entry on a microtask, so
    // let that run before the spy goes.
    cleanup();
    await Promise.resolve();
    historyBackSpy.mockRestore();
  });

  it('renders the title and children', () => {
    render(
      <Modal title="My Modal" onClose={vi.fn()}>
        <p>Modal body</p>
      </Modal>,
    );
    expect(screen.getAllByText('My Modal').length).toBeGreaterThan(0);
    expect(screen.getByText('Modal body')).toBeTruthy();
  });

  it('locks body scroll while mounted and restores on unmount', () => {
    const { unmount } = render(
      <Modal title="Test" onClose={vi.fn()}>
        body
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('calls onClose when the desktop backdrop is clicked', () => {
    const onClose = vi.fn();
    // `baseElement`, not `container`: the modal is portaled to document.body, so it is not a
    // descendant of the render container.
    const { baseElement } = render(
      <Modal title="Test" onClose={onClose}>
        body
      </Modal>,
    );
    const backdrop = baseElement.querySelector('[data-layout="desktop"]') as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('renders a submit footer when onSubmit is provided', () => {
    render(
      <Modal title="Test" onClose={vi.fn()} onSubmit={vi.fn()} submitLabel="Publish">
        body
      </Modal>,
    );
    expect(screen.getAllByText('Publish').length).toBeGreaterThan(0);
  });

  it('calls onSubmit when the submit button is clicked', () => {
    const onSubmit = vi.fn();
    render(
      <Modal title="Test" onClose={vi.fn()} onSubmit={onSubmit} submitLabel="Save">
        body
      </Modal>,
    );
    fireEvent.click(screen.getAllByText('Save')[0]!);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  /**
   * The portal is what keeps a modal readable when whatever opened it is faded or transformed —
   * CSS `opacity` applies to a whole subtree and a child cannot opt out, so a dialog rendered
   * inside the weekly menu's dimmed future-day card came out half-transparent.
   */
  it('renders outside the tree that opened it, into document.body', () => {
    const { container, baseElement } = render(
      <div className="opacity-50">
        <Modal title="Portaled" onClose={vi.fn()}>
          body
        </Modal>
      </div>,
    );

    expect(container.querySelector('.modal-shell')).toBeNull();
    const shell = baseElement.querySelector('.modal-shell');
    expect(shell).not.toBeNull();
    expect(shell!.closest('.opacity-50')).toBeNull();
  });

  it('calls onClose when the browser back button is pressed', () => {
    const onClose = vi.fn();
    render(
      <Modal title="Test" onClose={onClose}>
        body
      </Modal>,
    );
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('discards its pushed history entry when closed without a back-press', async () => {
    const { unmount } = render(
      <Modal title="Test" onClose={vi.fn()}>
        body
      </Modal>,
    );
    unmount();
    await Promise.resolve();
    expect(historyBackSpy).toHaveBeenCalledOnce();
  });

  it('is a modal dialog named by its title', () => {
    render(
      <Modal title="Log meal" onClose={vi.fn()}>
        body
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log meal' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
  });

  it('closes on Escape, but only the topmost modal', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <>
        <Modal title="Outer" onClose={outer}>
          outer
        </Modal>
        <Modal title="Inner" onClose={inner}>
          inner
        </Modal>
      </>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });

  it('leaves Escape to a child that already handled it', () => {
    const onClose = vi.fn();
    render(
      <Modal title="Test" onClose={onClose}>
        body
      </Modal>,
    );
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    expect(onClose).not.toHaveBeenCalled();
  });
  // A field with autoFocus moves focus into the dialog before effects run; the opener must be the
  // button that was focused when the dialog opened, not that field.
  it('hands focus back to the opener on close, even when a child autofocuses', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = render(
      <Modal title="Test" onClose={vi.fn()}>
        <input autoFocus aria-label="Name" />
      </Modal>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
