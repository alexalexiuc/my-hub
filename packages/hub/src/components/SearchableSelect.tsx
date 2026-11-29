'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { ChevronDownOutlineIcon, XOutlineIcon } from '@/components/icons';
import { MobileSelectSheet } from './MobileSelectSheet';
import {
  applyDropdownFilter,
  buildDropdownFuse,
  type DropdownOption,
  type SelectCreateOption,
} from './searchableSelect.utils';

// Re-export so consumers can import option types from this file.
export type { DropdownOption, SelectCreateOption } from './searchableSelect.utils';
export { buildDropdownFuse, applyDropdownFilter } from './searchableSelect.utils';

function getScrollParentBottom(node: HTMLElement): number {
  let el: HTMLElement | null = node.parentElement;
  while (el && el !== document.body) {
    const { overflowY, overflow } = window.getComputedStyle(el);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflow === 'auto' || overflow === 'scroll') {
      return el.getBoundingClientRect().bottom;
    }
    el = el.parentElement;
  }
  return window.innerHeight;
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    setIsMobile(mq.matches);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isMobile;
}

type SearchableSelectBaseProps = {
  options: DropdownOption[];
  /** ID of the selected option. The display label is derived from `options`. */
  value?: string | number;
  onChange: (item: DropdownOption | null) => void;
  renderOption?: (item: DropdownOption) => React.ReactNode;
  placeholder?: string;
  noResultsText?: string;
  maxResults?: number;
  closeOnChange?: boolean;
  createOption?: SelectCreateOption;
  clearable?: boolean;
  clearAriaLabel?: string;
  inputClassName?: string;
  menuClassName?: string;
  optionClassName?: string;
};

type SearchableSelectSearchableProps = SearchableSelectBaseProps & {
  searchable?: true;
  /** Enable fuzzy search on the option value. Pass `true` for defaults or `{ threshold }` to tune. */
  fuse?: boolean | { threshold: number };
  inputProps?: Omit<React.ComponentPropsWithoutRef<'input'>, 'value' | 'placeholder' | 'onChange'>;
};

type SearchableSelectNonSearchableProps = SearchableSelectBaseProps & {
  /** When false, renders a clickable label instead of an input — no filtering, shows all options. */
  searchable: false;
  fuse?: never;
  inputProps?: never;
};

export type SearchableSelectProps = SearchableSelectSearchableProps | SearchableSelectNonSearchableProps;

export function SearchableSelect({
  options,
  value,
  onChange,
  renderOption,
  placeholder,
  noResultsText,
  maxResults,
  closeOnChange = true,
  fuse,
  searchable = true,
  createOption,
  clearable = false,
  clearAriaLabel = 'Clear selection',
  inputClassName,
  menuClassName,
  optionClassName,
  inputProps,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [menuAbove, setMenuAbove] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const listboxId = useId();
  // Keyboard highlight within the open list (-1: none). Arrow keys move it, Enter picks it.
  const [highlight, setHighlight] = useState(-1);

  const selectedLabel = String(options.find(o => o.id === value)?.value ?? '');
  const [searchQuery, setSearchQuery] = useState('');
  const displayValue = open ? searchQuery : selectedLabel;
  const inputPlaceholder = open && selectedLabel ? selectedLabel : placeholder;

  function closeDropdown() {
    setOpen(false);
    setSearchQuery('');
    setHighlight(-1);
  }

  function pick(item: DropdownOption) {
    onChange(item);
    setSearchQuery('');
    setHighlight(-1);
    if (closeOnChange) setOpen(false);
  }

  const fuseInstance = useMemo(() => buildDropdownFuse(options, fuse), [options, fuse]);

  const trimmedQuery = searchQuery.trim();

  const results = useMemo(() => {
    const matches = applyDropdownFilter(options, trimmedQuery, searchable, fuseInstance);
    return typeof maxResults === 'number' ? matches.slice(0, maxResults) : matches;
  }, [searchable, trimmedQuery, options, fuseInstance, maxResults]);
  // The highlight follows the list as it filters: never past its end.
  const activeIndex = Math.min(highlight, results.length - 1);

  const showCreateOption = useMemo(() => {
    if (!createOption) return false;
    if (createOption.shouldShow) {
      return createOption.shouldShow(trimmedQuery, options);
    }
    if (!trimmedQuery) return false;

    return !options.some(item => String(item.value).trim().toLowerCase() === trimmedQuery.toLowerCase());
  }, [createOption, trimmedQuery, options]);

  const canClear = clearable && value != null;

  useLayoutEffect(() => {
    if (!open || isMobile) {
      setMenuAbove(prev => (prev ? false : prev));
      return;
    }
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const containerBottom = getScrollParentBottom(rootRef.current!);
    setMenuAbove(containerBottom - rect.bottom < 220);
  }, [open, isMobile]);

  // Listen only while the list is open: a closed one has nothing to close.
  useEffect(() => {
    if (!open) return;
    function handlePointerOutside(event: MouseEvent | TouchEvent) {
      if (isMobile) return;
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        closeDropdown();
      }
    }

    function handleEscape(event: KeyboardEvent) {
      // Only an open list consumes Escape. Marking it handled stops an enclosing Modal from
      // closing on the same key press, which would throw away the whole form.
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        closeDropdown();
      }
    }

    document.addEventListener('mousedown', handlePointerOutside);
    document.addEventListener('touchstart', handlePointerOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerOutside);
      document.removeEventListener('touchstart', handlePointerOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open, isMobile]);

  const listVisible =
    !isMobile && open && (results.length > 0 || showCreateOption || (trimmedQuery.length > 0 && !!noResultsText));
  const optionId = (index: number) => `${listboxId}-opt-${index}`;

  /** Arrow keys walk the list, Enter picks the highlighted option. Escape is handled above. */
  function handleListKeys(event: React.KeyboardEvent<HTMLInputElement | HTMLButtonElement>) {
    inputProps?.onKeyDown?.(event as React.KeyboardEvent<HTMLInputElement>);
    if (isMobile || event.defaultPrevented) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (results.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // From no highlight, ArrowDown starts at the first option and ArrowUp at the last.
      const fresh = step > 0 ? 0 : results.length - 1;
      setHighlight(activeIndex < 0 ? fresh : (activeIndex + step + results.length) % results.length);
    } else if (event.key === 'Enter' && open) {
      // Never let Enter on an open list submit the surrounding form: typing "waist" and pressing
      // Enter saved the measurement under its old type. It picks the highlighted option; else it
      // creates what was typed when that is offered (no option is exactly it, so the first fuzzy
      // match would be a different item), or picks the first match; with nothing typed it closes.
      event.preventDefault();
      const highlighted = results[activeIndex];
      if (highlighted) {
        pick(highlighted);
      } else if (showCreateOption && createOption) {
        createOption.onCreate(trimmedQuery);
        closeDropdown();
      } else if (trimmedQuery && results[0]) {
        pick(results[0]);
      } else {
        closeDropdown();
      }
    }
  }

  // Keep the highlighted option in view.
  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  // Shared by both triggers. The search input is a `combobox`; the non-searchable trigger stays a
  // button, which with `aria-haspopup="listbox"` is already the correct pattern for a button that
  // opens a list.
  const listTriggerProps = {
    'aria-expanded': listVisible,
    'aria-controls': listboxId,
    'aria-haspopup': 'listbox' as const,
    'aria-activedescendant': listVisible && activeIndex >= 0 ? optionId(activeIndex) : undefined,
    onKeyDown: handleListKeys,
  };

  return (
    <div ref={rootRef} className="relative">
      {isMobile && open && (
        <MobileSelectSheet
          options={options}
          maxResults={maxResults}
          value={value}
          onChange={item => {
            onChange(item);
          }}
          onClose={() => setOpen(false)}
          closeOnChange={closeOnChange}
          placeholder={placeholder}
          searchable={searchable !== false}
          fuse={fuse}
          renderOption={renderOption}
          noResultsText={noResultsText}
          clearable={clearable}
          clearAriaLabel={clearAriaLabel}
          createOption={createOption}
        />
      )}
      <div className="relative">
        {searchable ? (
          <Input
            {...inputProps}
            value={displayValue}
            onChange={event => setSearchQuery(event.target.value)}
            onFocus={event => {
              inputProps?.onFocus?.(event);
              setSearchQuery('');
              setOpen(true);
            }}
            autoComplete={inputProps?.autoComplete ?? 'off'}
            autoCorrect={inputProps?.autoCorrect ?? 'off'}
            autoCapitalize={inputProps?.autoCapitalize ?? 'none'}
            spellCheck={inputProps?.spellCheck ?? false}
            {...listTriggerProps}
            role="combobox"
            aria-autocomplete="list"
            placeholder={inputPlaceholder}
            variant="ghost"
            className={cn('w-full text-[15px]', canClear && 'pr-7', inputClassName)}
          />
        ) : (
          <Button
            type="button"
            variant="transparent"
            size="xs"
            onClick={() => setOpen(prev => !prev)}
            {...listTriggerProps}
            className={cn(
              'flex w-full cursor-pointer items-center justify-between gap-1 rounded-none p-0 text-left font-normal',
              canClear && 'pr-7',
              inputClassName,
            )}
          >
            <span className="truncate">
              {selectedLabel || <span className="text-[var(--subtle)]">{placeholder}</span>}
            </span>
            <ChevronDownOutlineIcon
              className={cn(
                'ml-1 size-[10px] shrink-0 text-[var(--subtle)] transition-transform duration-150',
                open && 'rotate-180',
              )}
            />
          </Button>
        )}

        {canClear && (
          <Button
            type="button"
            variant="transparent"
            size="xs"
            aria-label={clearAriaLabel}
            title={clearAriaLabel}
            onMouseDown={event => {
              event.preventDefault();
              onChange(null);
              closeDropdown();
            }}
            className="absolute right-0 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-sm p-0 text-[var(--red)] hover:bg-[var(--red-d)]"
          >
            <XOutlineIcon className="size-3.5" />
          </Button>
        )}
      </div>

      {listVisible && (
        <div
          id={listboxId}
          role="listbox"
          className={cn(
            'absolute left-0 right-0 z-20 max-h-[200px] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--card2)] shadow-lg',
            menuAbove ? 'bottom-full mb-1' : 'top-full mt-1',
            menuClassName,
          )}
        >
          {results.map((item, index) => (
            <Button
              key={item.id}
              id={optionId(index)}
              type="button"
              role="option"
              aria-selected={item.id === value}
              tabIndex={-1}
              variant="transparent"
              size="xs"
              data-value={String(item.value)}
              onMouseDown={event => {
                event.preventDefault();
                pick(item);
              }}
              onMouseEnter={() => setHighlight(index)}
              className={cn(
                'flex w-full items-center gap-2 rounded-none px-3 py-[8px] text-left text-[13px] font-normal text-[var(--text)] hover:bg-[var(--card3)]',
                index === activeIndex && 'bg-[var(--card3)]',
                optionClassName,
              )}
            >
              {renderOption ? renderOption(item) : <span>{String(item.value)}</span>}
            </Button>
          ))}

          {results.length === 0 && trimmedQuery.length > 0 && noResultsText && (
            <div className="px-3 py-[8px] text-[12px] text-[var(--subtle)]">{noResultsText}</div>
          )}

          {showCreateOption && createOption && (
            <Button
              type="button"
              variant="transparent"
              size="xs"
              onMouseDown={event => {
                event.preventDefault();
                createOption.onCreate(trimmedQuery);
                closeDropdown();
              }}
              className={cn(
                'flex w-full items-center gap-1.5 rounded-none px-3 py-[8px] text-left text-[13px] font-normal text-[var(--accent)] hover:bg-[var(--card3)]',
                createOption.className,
              )}
            >
              {createOption.renderLabel ? (
                createOption.renderLabel(trimmedQuery)
              ) : (
                <>
                  <span>+</span>
                  <span>Create "{trimmedQuery}"</span>
                </>
              )}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
