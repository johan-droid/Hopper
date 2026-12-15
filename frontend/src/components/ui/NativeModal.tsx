import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './primitives';
import { useScrollLock } from './motion';
import { cn } from '../../lib/cn';

export interface NativeModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Accessible native <dialog> modal built per modern-web-guidance:
 * - Browser provides top-layer rendering, inert background, Esc/back dismissal,
 *   and focus return to the invoking trigger without redundant role/aria-modal.
 * - `dialog:modal` + `dialog::backdrop` CSS enforces overscroll-behavior containment.
 */
export const NativeModal: React.FC<NativeModalProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  className,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Native <dialog> already makes the rest of the page inert; lock page scroll
  // as well so wheel/touch overscroll cannot move the backdrop content.
  useScrollLock(open);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
      dialog.returnValue = '';
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      if (open) onClose();
    };
    const handleCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [open, onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      className={cn(
        'w-full rounded-xl border border-hairline-strong bg-raised p-0 text-ink shadow-modal backdrop:bg-canvas/80',
        open && 'native-dialog-enter',
        className
      )}
    >
      <div className={open ? '' : 'hidden'}>
        <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4">
          <div className="min-w-0">
            <h1 id={titleId} className="text-sm font-semibold text-ink">
              {title}
            </h1>
            {description ? (
              <p id={descriptionId} className="mt-0.5 text-xs text-ink-muted">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton label="Close dialog" size="sm" onClick={onClose}>
            <X className="h-4 w-4" aria-hidden />
          </IconButton>
        </div>
        {open ? <div className="px-5 py-4">{children}</div> : null}
      </div>
    </dialog>
  );
};
