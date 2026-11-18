/**
 * Admin, Front site, header (Joey, Nov 18: "all the features with adding changing the header image and adding sliders
 * or a video or an embedding slider evolution that we have on the community site I want that for the front page").
 * The community's own banner tools for the front site's header: a header picture with its gradient, slides (pictures
 * or YouTube and Vimeo videos) and Slider Revolution, saved in public.front_site_settings.hero (file 71). The front
 * site keeps its logo, motto and sign-up on top. Super Admin only, like the rest of the panel.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import {
  FRONT_HERO_DEFAULT_SHADE, FRONT_HERO_STILL, addFrontHeroSlide, emptyFrontHero, frontHeroShows, getFrontSiteHero, moveFrontHeroSlide,
  removeFrontHeroSlide, saveFrontSiteHero, setFrontHeroBanner, setFrontHeroBannerShade, setFrontHeroSettings, updateFrontHeroSlide,
  type FrontSiteHero, type HeroStep,
} from '@/core/frontSite';
import { useT } from '@/core/i18n';
import { isSuperAdmin } from '@/core/permissions';
import type { WriteResult } from '@/core/profile/schema';
import type { HeroSlider } from '@/core/types';
import { Button, Card, Skeleton } from '@/design-system';
import { HeroBanner } from '@/features/hero/HeroBanner';
import { HeroSlidesButton, type HeroSlidesApi } from '@/features/hero/HeroSlidesEditor';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { Errors } from './AdminDialog';

const KEY = ['front-site-hero'];
const PICTURE_OWNER = { kind: 'site', id: 'front_banner' } as const;

export function FrontSiteHeader() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const superAdmin = isSuperAdmin(viewer);
  const { data } = useQuery({ queryKey: KEY, queryFn: getFrontSiteHero, enabled: superAdmin });
  const latest = useRef<FrontSiteHero>(emptyFrontHero());
  if (data) latest.current = data;
  const [confirmReset, setConfirmReset] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState('');

  /** One step on the latest header, saved if it changed anything. */
  const apply = async (step: (hero: FrontSiteHero) => HeroStep): Promise<WriteResult<FrontSiteHero>> => {
    const result = step(latest.current);
    if (!result.ok) return result;
    if (!result.changed) return { ok: true, value: latest.current };
    const saved = await saveFrontSiteHero(viewer, result.value);
    if (saved.ok) {
      latest.current = saved.value;
      queryClient.setQueryData(KEY, saved.value);
    }
    return saved;
  };

  const slidesApi = useMemo<HeroSlidesApi>(() => ({
    get: () => latest.current,
    canEdit: (v) => isSuperAdmin(v),
    add: (_v, input) => apply((h) => addFrontHeroSlide(h, input)),
    update: (_v, id, input) => apply((h) => updateFrontHeroSlide(h, id, input)),
    remove: (_v, id) => apply((h) => removeFrontHeroSlide(h, id)),
    move: (_v, id, direction) => apply((h) => moveFrontHeroSlide(h, id, direction)),
    setSettings: (_v, settings) => apply((h) => setFrontHeroSettings(h, settings)),
  // apply reads the latest header through a ref, so one api serves the whole dialog.
  }), [viewer]);

  if (!superAdmin) return null;
  if (!data) return <Skeleton className="h-72" />;

  const banner = data.banner ?? FRONT_HERO_STILL;
  const shade = data.banner?.shade ?? FRONT_HERO_DEFAULT_SHADE;
  const shows = frontHeroShows(data);
  const done = (message: string) => (r: WriteResult<unknown>) => {
    if (r.ok) { setErrors([]); setStatus(message); } else { setErrors(r.errors); setStatus(''); }
    return r;
  };

  return (
    <Card as="section" aria-labelledby="front-header-h" className="p-6">
      <h2 id="front-header-h" className="font-display text-3xl">{t('FrontSite.header.title')}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">{t('FrontSite.header.intro')}</p>
      <HeroBanner banner={banner} shade={shade} hero={data} label={t('FrontSite.header.previewLabel')} showAdminNotes
        className="mt-4 h-44 w-full sm:h-56">
        {shows === 'own' && <p className="absolute inset-0 z-10 grid place-items-center break-words p-4 text-center text-sm text-white/80">{t('FrontSite.header.ownPreview')}</p>}
      </HeroBanner>
      <p className="mt-3 text-sm" aria-live="polite">
        {shows === 'slides' ? t('FrontSite.header.shows.slides', { count: data.slides.length, n: data.slides.length }) : t(`FrontSite.header.shows.${shows}`)}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <PictureEditButton slot="banner" trigger="button" label={t('FrontSite.header.changePicture')} ownerLabel={t('FrontSite.header.ownerLabel')}
          owner={PICTURE_OWNER} current={banner} shadeValue={shade}
          onSave={async (choice) => done(t('FrontSite.header.saved'))(await apply((h) => setFrontHeroBanner(h, choice)))}
          onSaveShade={async (s) => done(t('FrontSite.header.saved'))(await apply((h) => setFrontHeroBannerShade(h, s)))} />
        <HeroSlidesButton api={slidesApi} trigger="button" ownerLabel={t('FrontSite.header.ownerLabel')} banner={banner} bannerShade={shade}
          pictureOwner={PICTURE_OWNER} allowVideoUpload={false}
          onChanged={async (r: WriteResult<HeroSlider>) => { if (r.ok) setStatus(''); }} />
        {shows !== 'own' && !confirmReset && (
          <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setConfirmReset(true)}>{t('FrontSite.header.reset')}</Button>
        )}
      </div>
      {confirmReset && (
        <div role="group" aria-label={t('FrontSite.header.reset')} className="mt-3 flex flex-wrap items-center gap-3 border border-line p-3">
          <p className="min-w-0 flex-1 break-words text-sm">{t('FrontSite.header.resetConfirm')}</p>
          <Button type="button" variant="secondary" className="px-3 py-2" onClick={async () => {
            setConfirmReset(false);
            done(t('FrontSite.header.resetDone'))(await apply(() => ({ ok: true, value: emptyFrontHero(), changed: true })));
          }}>{t('FrontSite.header.resetYes')}</Button>
          <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setConfirmReset(false)}>{t('common:cancel')}</Button>
        </div>
      )}
      <p role="status" className="mt-2 text-xs text-muted">{status}</p>
      <p className="mt-1 text-xs text-muted">{t('FrontSite.header.onTop')}</p>
      <Errors errors={errors} />
    </Card>
  );
}
