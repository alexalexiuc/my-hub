import { ReceiptFilterStates } from '@my-hub/shared/constants';
import { Button, Input, Select } from '@/components';
import { RECEIPT_PERIODS, type ReceiptFilter, type ReceiptPeriod } from './receipt-filter.utils';

const STATES = [
  { state: null, label: 'All' },
  { state: ReceiptFilterStates.Check, label: 'To check' },
  { state: ReceiptFilterStates.Unpaid, label: 'No payment' },
];
const PERIODS = Object.entries(RECEIPT_PERIODS).map(([value, label]) => ({ value, label }));

type ReceiptFiltersProps = { filter: ReceiptFilter; onChange: (filter: ReceiptFilter) => void };

export function ReceiptFilters({ filter, onChange }: ReceiptFiltersProps) {
  return (
    <div role="search" aria-label="Filter receipts" className="flex flex-col gap-2 md:flex-row md:items-center">
      <Input
        type="search"
        aria-label="Search shop or item"
        placeholder="Search shop or item"
        value={filter.search}
        onChange={event => onChange({ ...filter, search: event.target.value })}
        className="md:max-w-[280px]"
      />
      <div className="flex items-center gap-1.5">
        {STATES.map(({ state, label }) => (
          <Button
            key={label}
            variant="fin-pill"
            size="sm"
            active={filter.state === state}
            aria-pressed={filter.state === state}
            onClick={() => onChange({ ...filter, state })}
            className="shrink-0"
          >
            {label}
          </Button>
        ))}
        <Select
          aria-label="Date"
          value={filter.period}
          onChange={event => onChange({ ...filter, period: event.target.value as ReceiptPeriod })}
          options={PERIODS}
          className="ml-auto w-auto min-w-0"
        />
      </div>
    </div>
  );
}
