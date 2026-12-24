import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/** A side sheet. The native dialog gives focus trapping, Escape and focus return. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open) dialog.current?.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="sheet" aria-label={title} onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="min-h-full p-6 sm:p-8">
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
          <button type="button" className="btn btn-text -mt-1 -mr-2" aria-label="Close" onClick={onClose}><X size={20} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
