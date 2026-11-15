import { bannerShade, setHomeImage, setHomeImageShade } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { AdminSection, PageAdminPanel } from '@/features/admin/PageAdminPanel';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { useRefreshAfterPicture } from '@/features/media/usePictureSaver';
import { useSiteImages } from '@/features/media/useSiteImages';

/**
 * The Home page's Admin section, kept for the Super Admin in Studio. Studio's own photos (hero, tiles, Lab card)
 * have "Change photo" right on them; this section still holds what Studio doesn't show: the Classic and Calm
 * layouts' Home banner, its slides and gradient, and their Indie Film Lab card picture.
 * Same controls as the classic page's Admin section (features/feed/HomePage.tsx).
 */
export function HomeAdmin({ actions }: { actions?: React.ReactNode }) {
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  const images = useSiteImages();
  // Everyone else gets the row's other buttons (Arrange cards) on their own.
  if (!isSuperAdmin(viewer)) return actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null;
  return (
    <AdminSection context="the Home page" actions={actions}>
      <p className="mb-3 text-sm text-muted">Studio’s photos change from their own “Change photo” buttons. These settings are for the Classic and Calm layouts’ Home page.</p>
      <PageAdminPanel
        ownerLabel="the Home page’s"
        pictureOwner={{ kind: 'site', id: 'home_banner' }}
        banner={{ current: images.hero, shade: bannerShade(images.hero), onSave: async (p) => refresh(await setHomeImage(viewer, 'hero', p)), onSaveShade: async (s) => refresh(await setHomeImageShade(viewer, 'hero', s)) }}
        slides={{ owner: { kind: 'site', slot: 'hero' }, banner: images.hero, bannerShade: bannerShade(images.hero), pageHasTitle: true, onChanged: refresh }}
      >
        <section aria-labelledby="studio-home-lab-card" className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 id="studio-home-lab-card" className="label-caps text-tungsten">Indie Film Lab card (Classic and Calm)</h3>
          <div><PictureEditButton slot="banner" trigger="button" label="Change card picture" ownerLabel="the Indie Film Lab card on the Home page" owner={{ kind: 'site', id: 'home_lab_card' }} current={images.lab} onSave={async (p) => refresh(await setHomeImage(viewer, 'lab', p))} /></div>
        </section>
      </PageAdminPanel>
    </AdminSection>
  );
}
