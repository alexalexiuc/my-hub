import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SwipeRow } from './SwipeRow';

function renderRow(props: Partial<React.ComponentProps<typeof SwipeRow>> = {}) {
  const handlers = { onOpen: vi.fn(), onClose: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  render(
    <>
      <SwipeRow isOpen={false} {...handlers} {...props}>
        <span>Oats</span>
      </SwipeRow>
      <button type="button">Elsewhere</button>
    </>,
  );
  return handlers;
}

describe('SwipeRow', () => {
  // The icon-only buttons used to have no accessible name at all.
  it('names its icon-only action buttons', () => {
    renderRow({ secondAction: { icon: <span />, onClick: vi.fn(), label: 'Merge' } });
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeTruthy();
  });

  it('runs the action and closes the row', () => {
    const { onEdit, onClose } = renderRow({ isOpen: true });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalled();
  });

  // An open row used to stay open until it was swiped back.
  it('closes when the user touches anything outside it, and not on a touch inside it', () => {
    const { onClose } = renderRow({ isOpen: true });
    fireEvent.pointerDown(screen.getByText('Oats'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not listen for outside touches while closed', () => {
    const { onClose } = renderRow();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
