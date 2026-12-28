import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { Avatar, Card, Icon } from '@/design-system';
import { ComposerDialog } from './Composer';
import type { ComposerRoom } from './audienceNote';
import { useT } from '@/core/i18n';

/** The "share something" bar that opens the composer. Hidden for signed-out visitors. */
export function SharePrompt({ defaultAudience, room, label: givenLabel }: { defaultAudience?: string; room?: ComposerRoom; label?: string }) {
  const { t } = useT('media');
  const label = givenLabel ?? t('SharePrompt.label');
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  if (!viewer.member) return null;
  return (
    <>
      <Card className="flex items-center gap-3 p-4">
        <Avatar member={viewer.member} />
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 border border-line bg-surface-2 px-4 py-3 text-start text-sm text-muted transition hover:border-tungsten hover:text-text"
        >
          <span className="min-w-0 break-words">{label}</span>
          <Icon name="plus" className="size-4 shrink-0 text-tungsten" />
        </button>
      </Card>
      <ComposerDialog open={open} onOpenChange={setOpen} defaultAudience={defaultAudience} room={room} />
    </>
  );
}
