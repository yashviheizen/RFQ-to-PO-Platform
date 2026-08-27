import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { classNames } from '@/lib/format';

type Size = 'sm' | 'md' | 'lg' | 'xl' | 'full';
const sizeClass: Record<Size, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  // A pasted spreadsheet is as wide as the sheet it came from; a 4xl dialog
  // would put every column behind a horizontal scrollbar.
  full: 'max-w-[min(1500px,96vw)]',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
  footer,
  fitViewport = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: string;
  size?: Size;
  children: ReactNode;
  footer?: ReactNode;
  /**
   * Cap the dialog at the viewport and scroll its body instead of the page —
   * the header and the footer buttons then stay put however long the form is.
   * This is what Drawer has always done; it is opt-in here only because a
   * scrolling body clips anything a child positions outside it, so each dialog
   * is switched over once it has been looked at.
   */
  fitViewport?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className={classNames(
        'fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-6',
        fitViewport ? 'overflow-hidden' : 'overflow-y-auto'
      )}
    >
      <div className="fixed inset-0 bg-surface-900/40 backdrop-blur-[1px] animate-fade-in" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={classNames(
          'relative z-10 my-8 w-full rounded-2xl bg-white shadow-pop animate-slide-up',
          // my-8 plus the wrapper's sm:p-6 is 7rem of vertical chrome.
          fitViewport && 'flex max-h-[calc(100vh-7rem)] flex-col',
          sizeClass[size]
        )}
      >
        {(title || subtitle) && (
          <div
            className={classNames(
              'flex items-start justify-between gap-4 border-b border-surface-100 px-5 py-3.5',
              fitViewport && 'shrink-0'
            )}
          >
            <div>
              {title && <h2 className="text-base font-semibold text-surface-800">{title}</h2>}
              {subtitle && <p className="mt-0.5 text-[12px] text-surface-500">{subtitle}</p>}
            </div>
            <button
              onClick={onClose}
              className="-mr-1 rounded-lg p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        <div className={classNames('px-5 py-4', fitViewport && 'min-h-0 flex-1 overflow-y-auto')}>
          {children}
        </div>
        {footer && (
          <div
            className={classNames(
              'flex items-center justify-end gap-2 border-t border-surface-100 px-5 py-3.5',
              fitViewport && 'shrink-0 rounded-b-2xl bg-white'
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
