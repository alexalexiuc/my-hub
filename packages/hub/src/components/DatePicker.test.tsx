import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DatePicker } from './DatePicker';

vi.mock('@my-hub/shared/utils', async () => ({
  formatDateRangeStr: (await vi.importActual<typeof import('@my-hub/shared/utils')>('@my-hub/shared/utils'))
    .formatDateRangeStr,
  shiftMonthStr: vi.fn((m: string, delta: number) => (delta < 0 ? 'prev-month' : 'next-month')),
  formatMonthStr: vi.fn((m: string) => m),
  shiftWeekStr: vi.fn((m: string, delta: number) => (delta < 0 ? 'prev-week' : 'next-week')),
  formatWeekRangeStr: vi.fn((m: string) => m),
  dateToString: vi.fn(() => '2026-11-29'),
  shiftDateStr: vi.fn(() => '2026-11-28'),
}));

describe('DatePicker', () => {
  it('renders the current month label', () => {
    render(<DatePicker month="2026-06" onChange={vi.fn()} />);
    // Use heading role to target the h2 specifically (container div also matches getByText)
    expect(screen.getByRole('heading', { name: '2026-06' })).toBeTruthy();
  });

  it('calls onChange with the previous month when the back arrow is clicked', () => {
    const onChange = vi.fn();
    render(<DatePicker month="2026-06" onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Previous month'));
    expect(onChange).toHaveBeenCalledWith({ month: 'prev-month' });
  });

  it('calls onChange with the next month when the forward arrow is clicked', () => {
    const onChange = vi.fn();
    render(<DatePicker month="2026-06" onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Next month'));
    expect(onChange).toHaveBeenCalledWith({ month: 'next-month' });
  });

  it('disables the next-month arrow when month reaches maxMonth', () => {
    render(<DatePicker month="2026-06" onChange={vi.fn()} maxMonth="2026-06" />);
    const nextBtn = screen.getByLabelText('Next month') as HTMLButtonElement;
    expect(nextBtn.disabled).toBe(true);
  });

  it('shows a Today pill when the displayed month differs from currentMonth', () => {
    render(<DatePicker month="2026-03" onChange={vi.fn()} currentMonth="2026-06" />);
    expect(screen.getByText('Today')).toBeTruthy();
  });

  it('does not show a Today pill when displayed month matches currentMonth', () => {
    render(<DatePicker month="2026-06" onChange={vi.fn()} currentMonth="2026-06" />);
    expect(screen.queryByText('Today')).toBeNull();
  });

  it('renders the week label and steps by week in week mode', () => {
    const onChange = vi.fn();
    render(<DatePicker month="2026-06-01" dateMode="week" onChange={onChange} />);
    expect(screen.getByRole('heading', { name: '2026-06-01' })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Previous week'));
    expect(onChange).toHaveBeenCalledWith({ month: 'prev-week' });

    fireEvent.click(screen.getByLabelText('Next week'));
    expect(onChange).toHaveBeenCalledWith({ month: 'next-week' });
  });

  // Read "Jan 1 – Dec 31, 2025": the year of the first date only.
  it.each([
    ['2025-01-01', '2026-12-31', 'Jan 1, 2025 – Dec 31, 2026'],
    ['2026-01-05', '2026-03-31', 'Jan 5 – Mar 31, 2026'],
    ['2026-01-05', '', 'From Jan 5, 2026'],
    ['', '2026-03-31', 'Until Mar 31, 2026'],
    ['', '', 'Select range'],
  ])('labels the range %s to %s', (fromDate, toDate, label) => {
    render(
      <DatePicker
        month="2026-06"
        dateMode="range"
        extendedFilters
        fromDate={fromDate}
        toDate={toDate}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByText(label)).toBeTruthy();
  });

  it('disables the previous-week arrow once month reaches minMonth', () => {
    render(<DatePicker month="2026-06-01" dateMode="week" onChange={vi.fn()} minMonth="2026-06-01" />);
    const prevBtn = screen.getByLabelText('Previous week') as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
  });
});

describe('DatePicker day input', () => {
  function openDayInput(onChange = vi.fn()) {
    render(<DatePicker month="2026-06-15" dateMode="day" maxMonth="2026-11-29" onChange={onChange} />);
    fireEvent.click(screen.getByText(/Jun 15/));
    return document.querySelector('input[type="date"]') as HTMLInputElement;
  }

  // Typing a year passes through 0002, 0020 and 0202; each was refused and React put the old date
  // back, so the year segment never reached 2026.
  it('keeps an in-between typed value on screen, and commits only the finished date', () => {
    const onChange = vi.fn();
    const input = openDayInput(onChange);

    for (const value of ['0002-06-15', '0020-06-15', '0202-06-15']) {
      fireEvent.keyDown(input, { key: value[3]! });
      fireEvent.change(input, { target: { value } });
      expect(input.value).toBe(value);
    }
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: '5' });
    fireEvent.change(input, { target: { value: '2025-06-15' } });
    expect(onChange).toHaveBeenCalledWith({ day: '2025-06-15' });
    // Typed, so it stays open for more editing (Enter closes it).
    expect(document.querySelector('input[type="date"]')).toBeTruthy();
  });

  it('never commits a typed date past max', () => {
    const onChange = vi.fn();
    const input = openDayInput(onChange);
    fireEvent.keyDown(input, { key: '7' });
    fireEvent.change(input, { target: { value: '2027-06-15' } });
    expect(input.value).toBe('2027-06-15');
    expect(onChange).not.toHaveBeenCalled();
  });

  // The date can move while the input is open (the Today pill); the input must follow it.
  it('shows the new date when it changes while the input is open', () => {
    const props = { dateMode: 'day', maxMonth: '2026-11-29', onChange: vi.fn() } as const;
    const { rerender } = render(<DatePicker month="2026-06-15" {...props} />);
    fireEvent.click(screen.getByText(/Jun 15/));
    const input = document.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.keyDown(input, { key: '0' });
    fireEvent.change(input, { target: { value: '0002-06-15' } });

    rerender(<DatePicker month="2026-11-29" {...props} />);
    expect((document.querySelector('input[type="date"]') as HTMLInputElement).value).toBe('2026-11-29');
  });

  it('commits and closes on a pick from the calendar', () => {
    const onChange = vi.fn();
    const input = openDayInput(onChange);
    fireEvent.change(input, { target: { value: '2026-06-10' } });
    expect(onChange).toHaveBeenCalledWith({ day: '2026-06-10' });
    expect(document.querySelector('input[type="date"]')).toBeNull();
  });
});

describe('DatePicker popover', () => {
  function openPicker(onChange = vi.fn()) {
    render(<DatePicker month="2026-06" onChange={onChange} extendedFilters />);
    fireEvent.click(screen.getByText('2026-06'));
    expect(screen.getByRole('button', { name: 'Date range' })).toBeTruthy();
  }

  // It used to stay open over the new period, still showing the old one's picker.
  it('closes when the arrows step to another period', () => {
    openPicker();
    fireEvent.click(screen.getByLabelText('Previous month'));
    expect(screen.queryByRole('button', { name: 'Date range' })).toBeNull();
  });

  it('closes on Escape and marks the key handled, so an enclosing modal stays open', () => {
    openPicker();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      document.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(screen.queryByRole('button', { name: 'Date range' })).toBeNull();
  });
});
