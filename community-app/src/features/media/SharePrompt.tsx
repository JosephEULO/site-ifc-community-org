import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { Avatar, Card, Icon } from '@/design-system';
import { ComposerDialog } from './Composer';

/** The "share something" bar that opens the composer. Hidden for signed-out visitors. */
export function SharePrompt({ defaultAudience, label = 'Share a clip, a still or a project update…' }: { defaultAudience?: string; label?: string }) {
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
          className="flex flex-1 items-center justify-between gap-3 border border-line bg-surface-2 px-4 py-3 text-left text-sm text-muted transition hover:border-tungsten hover:text-text"
        >
          <span>{label}</span>
          <Icon name="plus" className="size-4 text-tungsten" />
        </button>
      </Card>
      <ComposerDialog open={open} onOpenChange={setOpen} defaultAudience={defaultAudience} />
    </>
  );
}
