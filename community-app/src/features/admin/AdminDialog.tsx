import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { keepEscapeInEditor } from '@/features/richtext';

export const inputClass = 'w-full border border-line bg-[var(--color-input)] px-3 py-2.5 text-sm normal-case tracking-normal text-text focus:border-tungsten focus:outline-none not-[select]:[unicode-bidi:plaintext]';
export const labelClass = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';

/** The shared shell for the super-admin's create dialogs. */
export function AdminDialog({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content onEscapeKeyDown={keepEscapeInEditor} className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t border-line bg-surface p-6 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,640px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border">
          <Dialog.Title className="font-display text-3xl">{title}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Errors({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return <ul role="alert" className="list-disc ps-5 text-sm text-danger">{errors.map((m) => <li key={m}>{m}</li>)}</ul>;
}
