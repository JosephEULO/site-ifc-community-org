/**
 * The Lounge's "Start a conversation" card (Joey's Lounge mockup). It opens the site's usual composer, set to post in
 * the Lounge, so pictures, polls, questions and every posting rule work as they do everywhere else.
 */
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { Avatar, Icon } from '@/design-system';
import { ComposerDialog } from '@/features/media/Composer';
import { goldButton, StudioCard } from '../kit';

export function LoungeComposer({ spaceId }: { spaceId: string }) {
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  if (!viewer.member) return null;
  return (
    <StudioCard as="div" className="flex items-center gap-3 p-3 sm:p-4">
      <Avatar member={viewer.member} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-w-0 flex-1 truncate rounded-lg border border-line bg-surface-2 px-4 py-2.5 text-left text-[15px] text-text/85 transition hover:border-tungsten/70"
      >
        Start a conversation with the Collective...
      </button>
      <button type="button" onClick={() => setOpen(true)} aria-label="Add a photo or video" className="hidden size-10 place-items-center rounded-md text-text hover:bg-surface-2 hover:text-tungsten sm:grid">
        <Icon name="image" className="size-5" />
      </button>
      <button type="button" onClick={() => setOpen(true)} className={`${goldButton} px-6`}>Post</button>
      <ComposerDialog open={open} onOpenChange={setOpen} defaultAudience={spaceId} />
    </StudioCard>
  );
}
