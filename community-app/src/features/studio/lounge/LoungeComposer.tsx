/**
 * The Lounge's "Start a conversation" card (Joey's Lounge mockup). It opens the site's usual composer, set to post in
 * the Lounge, so pictures, polls, questions and every posting rule work as they do everywhere else.
 */
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { Avatar, Icon } from '@/design-system';
import { ComposerDialog } from '@/features/media/Composer';
import type { ComposerRoom } from '@/features/media/audienceNote';
import { goldButton, StudioCard } from '../kit';
import { useT } from '@/core/i18n';

export function LoungeComposer({ spaceId, room }: { spaceId: string; room?: ComposerRoom }) {
  const { viewer } = useViewer();
  const [open, setOpen] = useState(false);
  const { t } = useT('studioLounge');
  if (!viewer.member) return null;
  return (
    <StudioCard as="div" className="flex items-center gap-3 p-3 sm:p-4">
      <Avatar member={viewer.member} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-w-0 flex-1 break-words rounded-lg border border-line bg-surface-2 px-4 py-2.5 text-start text-[15px] text-text/85 transition hover:border-tungsten/70"
      >
        {t('Composer.prompt')}
      </button>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('Composer.media')} className="hidden size-10 place-items-center rounded-md text-text hover:bg-surface-2 hover:text-tungsten sm:grid">
        <Icon name="image" className="size-5" />
      </button>
      <button type="button" onClick={() => setOpen(true)} className={`${goldButton} px-6`}>{t('Composer.post')}</button>
      <ComposerDialog open={open} onOpenChange={setOpen} defaultAudience={spaceId} room={room} />
    </StudioCard>
  );
}
