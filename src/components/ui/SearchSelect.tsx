import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { classNames } from '@/lib/format';
import { FieldWrap } from './Field';

/**
 * A single-select dropdown you can type into. A plain <select> is fine for six
 * offices; it is unusable for a few hundred quotations or parties, where the
 * user knows the number or the customer name but not the position in the list.
 *
 * Deliberately dependency-free: filtering, keyboard navigation and
 * click-outside are a few dozen lines, and the project ships no combobox
 * library.
 */
export interface SearchOption {
  value: string;
  label: string;
  /** Second line under the label — customer, code, whatever identifies the row. */
  sublabel?: string;
  /** Right-aligned trailing text — a value, a date. */
  meta?: string;
  /** Extra text matched by the filter but never displayed. */
  keywords?: string;
}

/** Roughly the tallest the panel gets: the search row plus `max-h-72` of rows. */
const PANEL_MAX_PX = 330;

export function SearchSelect({
  label,
  required,
  value,
  onChange,
  options,
  placeholder = 'Select…',
  searchPlaceholder = 'Type to search…',
  emptyText = 'No matches',
  disabled,
  error,
  hint,
  wrapClassName,
  clearable = true,
}: {
  label?: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  error?: string;
  hint?: string;
  wrapClassName?: string;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  /**
   * The panel is absolutely positioned inside whatever scroll container holds
   * the field, so a field near the bottom of a modal body would have its list
   * clipped. Flip it above the trigger when the space below cannot hold it.
   */
  const [dropUp, setDropUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const terms = q.split(/\s+/);
    return options.filter((o) => {
      const hay = `${o.label} ${o.sublabel ?? ''} ${o.meta ?? ''} ${o.keywords ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [options, query]);

  // Keep the highlighted row inside the filtered list as the query narrows it.
  useEffect(() => setActive(0), [query, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      const below = window.innerHeight - rect.bottom;
      setDropUp(below < PANEL_MAX_PX && rect.top > below);
    }
    inputRef.current?.focus();
  }, [open]);

  const commit = (v: string) => {
    onChange(v);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = filtered[active];
      if (pick) commit(pick.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <FieldWrap label={label} required={required} error={error} hint={hint} className={wrapClassName}>
      <div ref={rootRef} className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className={classNames(
            'input flex w-full items-center gap-2 text-left',
            error && 'input-error',
            disabled && 'cursor-not-allowed bg-surface-50 text-surface-400'
          )}
        >
          <span className={classNames('min-w-0 flex-1 truncate', !selected && 'text-surface-400')}>
            {selected ? selected.label : placeholder}
          </span>
          {selected && selected.meta && (
            <span className="shrink-0 text-[12px] text-surface-400">{selected.meta}</span>
          )}
          {clearable && selected && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setOpen(false);
              }}
              className="shrink-0 rounded p-0.5 text-surface-400 hover:bg-surface-100 hover:text-surface-600"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 text-surface-400" />
        </button>

        {open && !disabled && (
          <div
            className={classNames(
              'absolute z-30 w-full overflow-hidden rounded-xl border border-surface-200 bg-white shadow-pop',
              dropUp ? 'bottom-full mb-1' : 'mt-1'
            )}
          >
            <div className="flex items-center gap-2 border-b border-surface-100 px-3 py-2">
              <Search className="h-4 w-4 shrink-0 text-surface-400" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-sm text-surface-800 placeholder:text-surface-400 focus:outline-none"
              />
            </div>
            <div className="max-h-72 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <p className="px-3 py-6 text-center text-[12px] text-surface-400">{emptyText}</p>
              ) : (
                filtered.map((o, i) => {
                  const isSel = o.value === value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => commit(o.value)}
                      className={classNames(
                        'flex w-full items-start gap-2 px-3 py-2 text-left',
                        i === active ? 'bg-brand-50' : 'bg-white'
                      )}
                    >
                      <Check
                        className={classNames(
                          'mt-0.5 h-3.5 w-3.5 shrink-0',
                          isSel ? 'text-brand-600' : 'text-transparent'
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-surface-800">{o.label}</span>
                        {o.sublabel && (
                          <span className="block truncate text-[11px] text-surface-500">{o.sublabel}</span>
                        )}
                      </span>
                      {o.meta && (
                        <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-surface-500">{o.meta}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </FieldWrap>
  );
}
