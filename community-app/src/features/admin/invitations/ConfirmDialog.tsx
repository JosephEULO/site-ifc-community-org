import * as Dialog from '@radix-ui/react-dialog';
import { useRef, type ReactNode } from 'react';
import { Button } from '@/design-system';

/**
 * A question before an action that sends email or can't be undone (Remove, Resend, Bulk invite). A real dialog: focus
 * starts on the safe answer, Escape or the safe answer cancels, and focus goes back to what opened it.
 */
export function ConfirmDialog({ title, description, confirm, cancel, danger = false, busy = false, onConfirm, onClose, children }: {
  title: string; description: string; confirm: string; cancel: string; danger?: boolean; busy?: boolean;
  onConfirm: () => void; onClose: () => void; children?: ReactNode;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/70" />
        <Dialog.Content
          onOpenAutoFocus={(e) => { e.preventDefault(); keep.current?.focus(); }}
          className="fixed inset-x-0 bottom-0 z-[80] border-t border-line bg-surface p-6 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,480px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border"
        >
          <Dialog.Title className="font-display text-2xl">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted">{description}</Dialog.Description>
          {children}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button ref={keep} type="button" variant="secondary" className="px-4 py-2" onClick={onClose}>{cancel}</Button>
            <Button type="button" variant={danger ? 'danger' : 'primary'} disabled={busy} className="px-4 py-2" onClick={onConfirm}>{confirm}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
