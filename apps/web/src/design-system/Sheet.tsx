import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface SheetProps {
  open: boolean;
  /** Called on Escape, the close button and a click on the backdrop. */
  onClose: () => void;
  /** The dialog's heading and accessible name. */
  title: string;
  /** Optional line under the title; becomes the dialog's description. */
  description?: ReactNode;
  children?: ReactNode;
  /** Pinned below the content, e.g. the primary action. */
  footer?: ReactNode;
  /** Width on larger screens. On phones a sheet is always full width. */
  size?: 'sm' | 'md' | 'lg';
  /** Element to focus when the sheet opens; defaults to the first focusable element. */
  initialFocus?: RefObject<HTMLElement | null>;
}

const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' };

/**
 * A modal dialog that is a bottom sheet on phones and a centred dialog from 640 px up.
 * Accessible: `role="dialog"` + `aria-modal`, labelled by its title, focus moves in and is
 * trapped (Tab cycles), Escape closes, the page behind is inert and does not scroll, and
 * focus returns to the control that opened it.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  initialFocus,
}: SheetProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const root = document.getElementById('root');
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    root?.setAttribute('inert', '');

    const panel = panelRef.current;
    // Focus the first control in the content (not the close button), else the panel itself.
    const first =
      initialFocus?.current ??
      panel?.querySelector<HTMLElement>(`[data-sheet-content] :is(${FOCUSABLE})`);
    (first ?? panel)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const firstItem = items[0]!;
      const lastItem = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      root?.removeAttribute('inert');
      opener?.focus?.();
    };
  }, [open, initialFocus]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-night/75 backdrop-blur-sm motion-safe:animate-[fade-in_260ms_ease-out]"
        onClick={() => onClose()}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`relative flex max-h-[90dvh] w-full flex-col rounded-t-[var(--radius-sheet)] border border-line bg-paper text-ink shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)] motion-safe:animate-[sheet-in_320ms_var(--ease-lumina)] sm:rounded-lg ${widths[size]}`}
      >
        <div aria-hidden="true" className="rule-gold absolute inset-x-6 top-0 sm:inset-x-10" />
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 pt-6 pb-4">
          <div>
            <h2 id={titleId} className="font-display text-2xl leading-tight font-light">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-sm text-ink-muted">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onClose()}
            aria-label="Close"
            className="-mt-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sunk hover:text-gold-soft"
          >
            <Icon name="close" />
          </button>
        </div>
        <div data-sheet-content className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <div className="border-t border-line px-6 py-4">{footer}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
