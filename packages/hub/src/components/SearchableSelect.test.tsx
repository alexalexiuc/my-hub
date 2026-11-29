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

  // Inside a form, Enter on the open list used to submit it with the old value still selected.
  it('picks the first match on Enter with nothing highlighted, without submitting the form', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <SearchableSelect options={options} onChange={onChange} placeholder="Search…" />
      </form>,
    );
    const combobox = screen.getByRole('combobox');
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'cher' } });
    const enter = fireEvent.keyDown(combobox, { key: 'Enter' });

    expect(enter).toBe(false); // default prevented: the browser's implicit submit never happens
    expect(onChange).toHaveBeenCalledWith(options[2]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  // "Chicken soup" fuzzily matches "Chicken salad"; picking that first match swapped in another item.
  it('creates what was typed on Enter when Create is offered, rather than the nearest match', () => {
    const onChange = vi.fn();
    const onCreate = vi.fn();
    render(
      <SearchableSelect
        options={[{ id: 'salad', value: 'Chicken salad' }]}
        onChange={onChange}
        placeholder="Search…"
        createOption={{ onCreate }}
      />,
    );
    const combobox = screen.getByRole('combobox');
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'Chicken soup' } });
    fireEvent.keyDown(combobox, { key: 'Enter' });

    expect(onCreate).toHaveBeenCalledWith('Chicken soup');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('only closes the list on Enter when nothing is typed or highlighted', () => {
    const onChange = vi.fn();
    render(<SearchableSelect options={options} onChange={onChange} placeholder="Search…" />);
    const combobox = screen.getByRole('combobox');
    fireEvent.focus(combobox);
    expect(fireEvent.keyDown(combobox, { key: 'Enter' })).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('option')).toBeNull();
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
