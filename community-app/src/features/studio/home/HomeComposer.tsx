import { useViewer } from '@/core/auth/useViewer';
import { Avatar, Icon } from '@/design-system';
import { goldButton, StudioCard } from '../kit';
import { useT } from '@/core/i18n';

const iconButton = 'grid size-9 place-items-center rounded-md text-text transition hover:bg-surface-2 hover:text-tungsten';

/**
 * The post box from Joey's mockup. It opens the site's one composer (the same dialog as everywhere else), where
 * photos, video, links, polls and project updates are added, so posting works exactly as it always has.
 * Hidden for signed-out visitors, like the classic share bar.
 */
export function HomeComposer({ onOpen }: { onOpen: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studio');
  if (!viewer.member) return null;
  return (
    <StudioCard as="div" className="flex gap-3 p-4">
      <Avatar member={viewer.member} size="row" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <button
          type="button"
          onClick={onOpen}
          className="w-full rounded-lg border border-line bg-surface-2 px-4 py-3 text-start text-sm text-muted transition hover:border-tungsten hover:text-text"
        >
          {t('Composer.prompt')}
        </button>
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button type="button" onClick={onOpen} className={iconButton} aria-label={t('Composer.photo')} title={t('Composer.photo')}><Icon name="image" className="size-5" /></button>
          <button type="button" onClick={onOpen} className={iconButton} aria-label={t('Composer.video')} title={t('Composer.video')}><Icon name="film" className="size-5" /></button>
          <button type="button" onClick={onOpen} className={iconButton} aria-label={t('Composer.link')} title={t('Composer.link')}><Icon name="link" className="size-5" /></button>
          <button type="button" onClick={onOpen} className={`${goldButton} ms-2 px-7 py-2`}>{t('Composer.post')}</button>
        </div>
      </div>
    </StudioCard>
  );
}
