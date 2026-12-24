import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { NearMe } from '../discover/NearMe';
import { PhotoHeader } from '../kit';

/** The Near Me page (switch near_me): what's near the member, under the site's photo header. */
export function NearMePage() {
  const { viewer } = useViewer();
  const { t } = useT('studioDiscover');
  const place = viewer.member?.location.trim();
  return (
    <div className="flex flex-col gap-5">
      <PhotoHeader photoId="project-feature" photoLabel={t('Near.photoLabel')} eyebrow={t('Page.title')} title={t('Near.title')}>
        {place ? t('Near.intro', { place }) : t('Near.introEmpty')}
      </PhotoHeader>
      <NearMe />
    </div>
  );
}
