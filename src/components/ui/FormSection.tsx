import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { classNames } from '@/lib/format';

/**
 * A collapsible band inside a form. Long master forms read as a wall of inputs;
 * grouping them under headings you can fold lets someone open the two fields
 * they came to change and leave the other thirty out of the way.
 *
 * `open` is controlled on purpose: a collapsed section must be forced open when
 * validation fails inside it, otherwise the form refuses to submit and points at
 * an error nobody can see.
 */
export function FormSection({
  title,
  summary,
  tone = 'default',
  open,
  onToggle,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title: ReactNode;
  /** Muted one-liner beside the title — state you want without expanding. */
  summary?: ReactNode;
  /** 'alert' marks a section holding validation errors. */
  tone?: 'default' | 'alert';
  open: boolean;
  onToggle: () => void;
  /** Rendered outside the toggle button, so controls here stay clickable. */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={classNames(
        'overflow-hidden rounded-xl border',
        tone === 'alert' ? 'border-rose-200' : 'border-surface-200',
        className
      )}
    >
      <div
        className={classNames(
          'flex items-center gap-2 px-3 py-2',
          tone === 'alert' ? 'bg-rose-50' : 'bg-surface-50'
        )}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 rounded"
        >
          <ChevronDown
            className={classNames(
              'h-4 w-4 shrink-0 transition-transform',
              !open && '-rotate-90',
              tone === 'alert' ? 'text-rose-500' : 'text-surface-400'
            )}
          />
          <span
            className={classNames(
              'shrink-0 text-[13px] font-semibold',
              tone === 'alert' ? 'text-rose-700' : 'text-surface-800'
            )}
          >
            {title}
          </span>
          {summary && (
            <span
              className={classNames(
                'truncate text-xs',
                tone === 'alert' ? 'text-rose-600' : 'text-surface-500'
              )}
            >
              {summary}
            </span>
          )}
        </button>
        {actions}
      </div>
      {open && <div className={bodyClassName ?? 'p-3'}>{children}</div>}
    </section>
  );
}
