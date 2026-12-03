import { Chip } from '../../design-system/Chip';

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  /** Extra words for screen readers and the tooltip, e.g. "before 12 pm". */
  hint?: string;
}

export interface FilterGroup<T extends string = string> {
  id: string;
  label: string;
  options: FilterOption<T>[];
  selected: T[];
  // Method syntax keeps groups of different value types assignable to FilterGroup<string>.
  onToggle(value: T): void;
}

/** Types one group by its own values (so `onToggle` gets e.g. a ShowFormat, not a string). */
export function filterGroup<T extends string>(group: FilterGroup<T>): FilterGroup {
  return group;
}

/**
 * Rows of toggle chips, one fieldset per group (format, price, time of day...). Any value
 * within a group may match; every group must match. "Clear filters" appears when one is on.
 */
export function FilterBar({
  groups,
  onClear,
  layout = 'row',
}: {
  groups: FilterGroup[];
  onClear: () => void;
  /** `row`: groups side by side (wrapping); `sidebar`: a row on small screens, stacked from lg. */
  layout?: 'row' | 'sidebar';
}) {
  const active = groups.some((group) => group.selected.length > 0);
  const visible = groups.filter((group) => group.options.length > 0);
  // Small screens: each group is one horizontally scrolling row, so filters stay compact.
  const wide = layout === 'row' ? 'sm' : 'lg';
  return (
    <div
      className={
        layout === 'row'
          ? 'flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:gap-x-8'
          : 'flex flex-col gap-4 lg:gap-6'
      }
    >
      {visible.map((group) => (
        <fieldset key={group.id} className="min-w-0">
          <legend className="mb-2 text-sm font-semibold text-ink">{group.label}</legend>
          <div
            className={`-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 ${
              wide === 'sm'
                ? 'sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0'
                : 'sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0'
            }`}
          >
            {group.options.map((option) => (
              <Chip
                key={option.value}
                selected={group.selected.includes(option.value)}
                onClick={() => group.onToggle(option.value)}
                title={option.hint}
                aria-label={option.hint ? `${option.label}, ${option.hint}` : undefined}
                className="min-h-11 shrink-0 whitespace-nowrap sm:min-h-9"
              >
                {option.label}
              </Chip>
            ))}
          </div>
        </fieldset>
      ))}
      {active && (
        <button
          type="button"
          onClick={onClear}
          className={`min-h-11 rounded-sm text-sm font-semibold text-ink underline underline-offset-4 hover:text-signal-text sm:min-h-9 ${
            layout === 'row' ? 'self-start sm:self-end' : 'self-start'
          }`}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}
