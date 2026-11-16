import { useQuery } from '@tanstack/react-query';
import { bannerShade, canManageInvites, getFeed, getSpace, setHomeImage, setHomeImageShade } from '@/core/api';
import { SpaceInvitesPanel } from '../spaces/SpaceInvites';
import { isSuperAdmin } from '@/core/permissions';
import { HeroBanner } from '../hero/HeroBanner';
import { AdminSection, PageAdminPanel } from '../admin/PageAdminPanel';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useSiteHeroes, useSiteImages } from '../media/useSiteImages';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { useViewer } from '@/core/auth/useViewer';
import type { ApplicationStatus } from '@/core/types';
import { ButtonLink, Card, Icon, MockBadge, Pill, Reveal } from '@/design-system';
import { PostCard } from '../feed/PostCard';
import { SharePrompt } from '../media/SharePrompt';
import { useT } from '@/core/i18n';

// Words for these live in lab.json (LabPage.inside.<id>, LabPage.previews.<id>, LabPage.testimonials.<id>, LabPage.how.<id>).
const inside = [
  { id: 'workshops', icon: 'events' as const },
  { id: 'challenges', icon: 'spark' as const },
  { id: 'roughCuts', icon: 'play' as const },
  { id: 'resources', icon: 'projects' as const },
];
const previews = ['challenge', 'workshop', 'screening'] as const;
const testimonials = ['editor', 'director'] as const;
const howSteps = ['apply', 'review', 'decision'] as const;

function StatusPanel({ status, signedIn }: { status: ApplicationStatus; signedIn: boolean }) {
  const { t } = useT('lab');
  if (!signedIn) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <ButtonLink to="/lab/apply" variant="lab">{t('StatusPanel.apply')}</ButtonLink>
        <p className="text-sm text-text/70">{t('StatusPanel.freeFirst')}</p>
      </div>
    );
  }
  switch (status) {
    case 'approved':
      return <Pill tone="lab" className="self-start text-sm"><Icon name="admin" className="size-4" />{t('StatusPanel.member')}</Pill>;
    case 'pending':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-projector/30 bg-projector-soft/70 p-4">
          <p className="font-medium text-projector">{t('StatusPanel.pendingTitle')}</p>
          <p className="mt-1 text-sm text-text/80">{t('StatusPanel.pendingBody')}</p>
          <ButtonLink to="/lab/apply" variant="secondary" className="mt-3 px-4 py-2.5">{t('StatusPanel.view')}</ButtonLink>
        </div>
      );
    case 'more_information_requested':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-tungsten/40 bg-ink/70 p-4">
          <p className="font-medium text-tungsten">{t('StatusPanel.infoTitle')}</p>
          <p className="mt-1 text-sm text-text/80">{t('StatusPanel.infoBody')}</p>
          <ButtonLink to="/lab/apply" variant="lab" className="mt-3 px-4 py-2.5">{t('StatusPanel.update')}</ButtonLink>
        </div>
      );
    case 'declined':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-line bg-ink/70 p-4">
          <p className="font-medium">{t('StatusPanel.declinedTitle')}</p>
          <ButtonLink to="/lab/apply" variant="secondary" className="mt-3 px-4 py-2.5">{t('StatusPanel.details')}</ButtonLink>
        </div>
      );
    case 'not_applied':
      return <ButtonLink to="/lab/apply" variant="lab" className="self-start">{t('StatusPanel.apply')}</ButtonLink>;
  }
}

export function LabPage() {
  const { t } = useT('lab');
  const { viewer, account } = useViewer();
  const isLabMember = viewer.spaceIds.includes(LAB_SPACE_ID);
  // The mock API only returns Lab posts to approved members; non-members get an empty list.
  const { data: labPosts } = useQuery({ queryKey: ['feed', LAB_SPACE_ID, account.id], queryFn: () => getFeed(viewer, LAB_SPACE_ID) });
  const banner = useSiteImages().labPage;
  const hero = useSiteHeroes().labPage;
  const refresh = useRefreshAfterPicture();
  // Lab invite links (plan 2b): Super Admins and the Lab's moderators make links that only open the application.
  const { data: labSpace } = useQuery({ queryKey: ['space', 'lab', account.id], queryFn: () => getSpace(viewer, 'lab'), enabled: Boolean(viewer.member) });
  const canInvite = Boolean(labSpace && canManageInvites(viewer, labSpace.space));

  return (
    <div className="flex flex-col gap-12">
      {/* i18n-ignore: "Indie Film Lab" is a name, the same in every language */}
      <HeroBanner banner={banner} shade={bannerShade(banner)} hero={hero} label="Indie Film Lab" showAdminNotes={isSuperAdmin(viewer)} className="min-h-[380px] w-full border border-line sm:letterbox sm:min-h-0">
        <div className="absolute inset-0 flex flex-col justify-end gap-4 p-6 sm:p-10">
          <p className="label-caps text-tungsten">{t('LabPage.eyebrow')}</p>
          {/* i18n-ignore: the Lab's name */}
          <h1 className="font-display text-5xl leading-[1.02] sm:text-7xl">Indie Film <em className="text-tungsten">Lab</em></h1>
          <p className="max-w-xl text-text/85">{t('LabPage.intro')}</p>
          <StatusPanel status={viewer.labApplication} signedIn={Boolean(viewer.member)} />
        </div>
      </HeroBanner>

      {/* The Lab page's Admin section (Joey, 2026-11-12): Super Admins only. The page has no picture over
          its banner, so there is no picture switch. */}
      {isSuperAdmin(viewer) && (
        <AdminSection context="the Indie Film Lab page" className="-mt-8">
          <PageAdminPanel
            ownerLabel="the Indie Film Lab page’s"
            pictureOwner={{ kind: 'site', id: 'lab_banner' }}
            banner={{ current: banner, shade: bannerShade(banner), onSave: async (p) => refresh(await setHomeImage(viewer, 'labPage', p)), onSaveShade: async (s) => refresh(await setHomeImageShade(viewer, 'labPage', s)) }}
            slides={{ owner: { kind: 'site', slot: 'labPage' }, banner, bannerShade: bannerShade(banner), pageHasTitle: true, onChanged: refresh }}
          />
        </AdminSection>
      )}

      {canInvite && labSpace && (
        <section aria-label={t('LabPage.inviteLinks')} className="-mt-4">
          <SpaceInvitesPanel space={labSpace.space} />
        </section>
      )}

      <section aria-labelledby="inside">
        <h2 id="inside" className="mb-5 font-display text-3xl">{t('LabPage.insideTitle')}</h2>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {inside.map((x, i) => (
            <li key={x.id}>
              <Reveal index={i} className="h-full">
                <Card className="h-full p-5">
                  <span className="grid size-10 place-items-center rounded-[var(--radius-card)] bg-projector-soft text-projector"><Icon name={x.icon} /></span>
                  <h3 className="mt-4 font-medium">{t(`LabPage.inside.${x.id}.title`)}</h3>
                  <p className="mt-1 text-sm text-muted">{t(`LabPage.inside.${x.id}.body`)}</p>
                </Card>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="previews">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="previews" className="font-display text-3xl">{t('LabPage.previewsTitle')}</h2>
          <p className="text-xs text-muted">{t('LabPage.previewsNote')}</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {previews.map((p) => (
            <li key={p}>
              <Card className="h-full border-projector/20 p-5">
                <p className="text-xs uppercase tracking-wider text-projector">{t(`LabPage.previews.${p}.kind`)}</p>
                <h3 className="mt-2 font-display text-2xl">{t(`LabPage.previews.${p}.title`)}</h3>
                <p className="mt-1 text-sm text-muted">{t(`LabPage.previews.${p}.body`)}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how" className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 id="how" className="font-display text-3xl">{t('LabPage.howTitle')}</h2>
          <ol className="mt-5 flex flex-col gap-4">
            {howSteps.map((step, i) => (
              <li key={step} className="flex gap-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-projector/40 font-display text-projector">{i + 1}</span>
                <span className="min-w-0"><span className="block font-medium">{t(`LabPage.how.${step}.title`)}</span><span className="block text-sm text-muted">{t(`LabPage.how.${step}.body`)}</span></span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-3xl">{t('LabPage.fromMembers')}</h2><MockBadge>{t('LabPage.sampleQuotes')}</MockBadge></div>
          <ul className="mt-5 flex flex-col gap-4">
            {testimonials.map((q) => (
              <li key={q}>
                <Card className="p-5">
                  <blockquote className="font-display text-2xl leading-snug">{t(`LabPage.testimonials.${q}.quote`)}</blockquote>
                  <p className="mt-2 text-xs text-muted">{t(`LabPage.testimonials.${q}.who`)}</p>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="lab-feed" className="flex flex-col gap-5">
        <h2 id="lab-feed" className="font-display text-3xl">{t('LabPage.discussions')}</h2>
        {isLabMember ? (
          <>
            <SharePrompt defaultAudience={LAB_SPACE_ID} label={t('LabPage.share')} />
            {labPosts?.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
          </>
        ) : (
          <div className="flex items-center gap-4 rounded-[var(--radius-card)] border border-dashed border-projector/30 p-6">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-projector-soft text-projector"><Icon name="lock" /></span>
            <p className="text-sm text-muted">{t('LabPage.closed')}</p>
          </div>
        )}
      </section>
    </div>
  );
}
