import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchableSelect } from './SearchableSelect';

const options = [
  { id: 'apple', value: 'Apple' },
  { id: 'banana', value: 'Banana' },
  { id: 'cherry', value: 'Cherry' },
];

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

describe('SearchableSelect', () => {
  it('renders the placeholder text', () => {
    render(<SearchableSelect options={options} onChange={vi.fn()} placeholder="Search…" />);
    expect(screen.getByPlaceholderText('Search…')).toBeTruthy();
  });

  it('shows options after focusing the input', () => {
    render(<SearchableSelect options={options} onChange={vi.fn()} placeholder="Search…" />);
    fireEvent.focus(screen.getByRole('combobox'));
    // getAllByText since the option Button and its inner span both match
    expect(screen.getAllByText('Apple').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Banana').length).toBeGreaterThan(0);
  });

  it('calls onChange with the selected option on mousedown', () => {
    const onChange = vi.fn();
    render(<SearchableSelect options={options} onChange={onChange} placeholder="Search…" />);
    fireEvent.focus(screen.getByRole('combobox'));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Banana' }));
    expect(onChange).toHaveBeenCalledWith(options[1]);
  });

  it('filters options based on the search query', () => {
    render(<SearchableSelect options={options} onChange={vi.fn()} placeholder="Search…" />);
    fireEvent.focus(screen.getByRole('combobox'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ban' } });
    expect(screen.getAllByText('Banana').length).toBeGreaterThan(0);
    expect(screen.queryByRole('option', { name: 'Apple' })).toBeNull();
  });

  it('closes the dropdown on Escape key', () => {
    render(<SearchableSelect options={options} onChange={vi.fn()} placeholder="Search…" />);
    fireEvent.focus(screen.getByRole('combobox'));
    expect(screen.getAllByText('Apple').length).toBeGreaterThan(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('option', { name: 'Apple' })).toBeNull();
  });
});

describe('SearchableSelect keyboard and semantics', () => {
  it('exposes a combobox that controls a listbox of options', () => {
    render(<SearchableSelect options={options} value="banana" onChange={vi.fn()} placeholder="Search…" />);
    const combobox = screen.getByRole('combobox');
    fireEvent.focus(combobox);
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('listbox').id).toBe(combobox.getAttribute('aria-controls'));
    expect(screen.getByRole('option', { name: 'Banana' }).getAttribute('aria-selected')).toBe('true');
  });

  it('moves the highlight with the arrow keys and picks it with Enter', () => {
    const onChange = vi.fn();
    render(<SearchableSelect options={options} onChange={onChange} placeholder="Search…" />);
    const combobox = screen.getByRole('combobox');
    fireEvent.focus(combobox);
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(combobox.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'Banana' }).id);
    fireEvent.keyDown(combobox, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(options[1]);
  });

  it('starts ArrowUp from the last option when nothing is highlighted', () => {
    render(<SearchableSelect options={options} onChange={vi.fn()} placeholder="Search…" />);
    const combobox = screen.getByRole('combobox');
    fireEvent.focus(combobox);
    fireEvent.keyDown(combobox, { key: 'ArrowUp' });
    const all = screen.getAllByRole('option');
    expect(combobox.getAttribute('aria-activedescendant')).toBe(all[all.length - 1]!.id);
  });

  it('marks Escape as handled while open, so an enclosing modal stays open', () => {
    render(<SearchableSelect options={options} onChange={vi.fn()} placeholder="Search…" />);
    fireEvent.focus(screen.getByRole('combobox'));
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
