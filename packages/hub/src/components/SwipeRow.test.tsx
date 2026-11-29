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

  /** One touch gesture on the row's content: start, a move per point, and the end at the last point. */
  function swipe(points: [x: number, y: number][]) {
    const target = screen.getByText('Oats');
    const touch = ([clientX, clientY]: [number, number]) => [{ clientX, clientY }];
    fireEvent.touchStart(target, { touches: touch(points[0]!) });
    for (const p of points.slice(1)) fireEvent.touchMove(target, { touches: touch(p) });
    fireEvent.touchEnd(target, { changedTouches: touch(points[points.length - 1]!) });
  }

  it('opens on a horizontal swipe left', () => {
    const { onOpen } = renderRow();
    swipe([
      [200, 100],
      [180, 102],
      [120, 104],
    ]);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  // A scroll down the list that drifted sideways used to open (or complete) the row under the thumb.
  it('ignores a gesture that starts out vertical, however far it then drifts sideways', () => {
    const onComplete = vi.fn();
    const { onOpen } = renderRow({ onComplete });
    swipe([
      [200, 100],
      [198, 130],
      [100, 200],
    ]);
    swipe([
      [100, 100],
      [102, 130],
      [250, 200],
    ]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    expect((screen.getByText('Oats').parentElement as HTMLElement).style.transform).toMatch(/^translateX\(0(px)?\)$/);
  });

  it('does not listen for outside touches while closed', () => {
    const { onClose } = renderRow();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
