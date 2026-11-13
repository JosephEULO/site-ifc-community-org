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

const inside = [
  { title: 'Workshops', body: 'Small-group sessions on directing, lighting, sound and the business of indie film.', icon: 'events' as const },
  { title: 'Monthly challenges', body: 'Make a complete short from a brief, crewed from the community talent pool.', icon: 'spark' as const },
  { title: 'Rough Cuts screenings', body: 'Screen works in progress and get structured, respectful feedback.', icon: 'play' as const },
  { title: 'Member resources', body: 'Templates, agreements and guides, including the Sweat Equity Agreement.', icon: 'projects' as const },
];

const previews = [
  { kind: 'Challenge preview', title: 'One Location, One Light', body: 'December brief: a complete short using a single location and a single light source.' },
  { kind: 'Workshop preview', title: 'Shoot With What You Got', body: 'Phone cinematography: lenses, exposure and stabilization with the gear in your pocket.' },
  { kind: 'Screening preview', title: 'Rough Cuts: Works-in-Progress Night', body: 'Members screen cuts in a supportive room and leave with clear notes.' },
];

const testimonials = [
  { quote: 'The Rough Cuts notes changed my ending. I finally trusted the quiet scene.', who: 'Lab member, editor' },
  { quote: 'I crewed my first challenge short entirely from people I met here.', who: 'Lab member, director' },
];

function StatusPanel({ status, signedIn }: { status: ApplicationStatus; signedIn: boolean }) {
  if (!signedIn) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <ButtonLink to="/lab/apply" variant="lab">Apply to Join Indie Film Lab</ButtonLink>
        <p className="text-sm text-text/70">Free Collective membership comes first, then your Lab application.</p>
      </div>
    );
  }
  switch (status) {
    case 'approved':
      return <Pill tone="lab" className="self-start text-sm"><Icon name="admin" className="size-4" />You're a Lab member</Pill>;
    case 'pending':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-projector/30 bg-projector-soft/70 p-4">
          <p className="font-medium text-projector">Application pending review</p>
          <p className="mt-1 text-sm text-text/80">Joseph reviews every application personally. While it's pending you can explore the public preview, but Lab discussions stay closed until you're approved.</p>
          <ButtonLink to="/lab/apply" variant="secondary" className="mt-3 px-4 py-2.5">View your application</ButtonLink>
        </div>
      );
    case 'more_information_requested':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-tungsten/40 bg-ink/70 p-4">
          <p className="font-medium text-tungsten">Joseph asked for more information</p>
          <p className="mt-1 text-sm text-text/80">Add what was asked and send your application again.</p>
          <ButtonLink to="/lab/apply" variant="lab" className="mt-3 px-4 py-2.5">Update your application</ButtonLink>
        </div>
      );
    case 'declined':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-line bg-ink/70 p-4">
          <p className="font-medium">Your application wasn't accepted this time</p>
          <ButtonLink to="/lab/apply" variant="secondary" className="mt-3 px-4 py-2.5">See the details</ButtonLink>
        </div>
      );
    case 'not_applied':
      return <ButtonLink to="/lab/apply" variant="lab" className="self-start">Apply to Join Indie Film Lab</ButtonLink>;
  }
}

export function LabPage() {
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
      <HeroBanner banner={banner} shade={bannerShade(banner)} hero={hero} label="Indie Film Lab" showAdminNotes={isSuperAdmin(viewer)} className="min-h-[380px] w-full border border-line sm:letterbox sm:min-h-0">
        <div className="absolute inset-0 flex flex-col justify-end gap-4 p-6 sm:p-10">
          <p className="label-caps text-tungsten">A Space inside the Indie Film Collective</p>
          <h1 className="font-display text-5xl leading-[1.02] sm:text-7xl">Indie Film <em className="text-tungsten">Lab</em></h1>
          <p className="max-w-xl text-text/85">An open workshop for independent storytellers: craft, psychology, and the business of making things without waiting for permission. Shoot with what you got, alongside people who will help you make it better.</p>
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
        <section aria-label="Invite links to apply" className="-mt-4">
          <SpaceInvitesPanel space={labSpace.space} />
        </section>
      )}

      <section aria-labelledby="inside">
        <h2 id="inside" className="mb-5 font-display text-3xl">What's inside</h2>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {inside.map((x, i) => (
            <li key={x.title}>
              <Reveal index={i} className="h-full">
                <Card className="h-full p-5">
                  <span className="grid size-10 place-items-center rounded-[var(--radius-card)] bg-projector-soft text-projector"><Icon name={x.icon} /></span>
                  <h3 className="mt-4 font-medium">{x.title}</h3>
                  <p className="mt-1 text-sm text-muted">{x.body}</p>
                </Card>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="previews">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="previews" className="font-display text-3xl">Public previews</h2>
          <p className="text-xs text-muted">Selected Lab activity, shared openly for everyone.</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {previews.map((p) => (
            <li key={p.title}>
              <Card className="h-full border-projector/20 p-5">
                <p className="text-xs uppercase tracking-wider text-projector">{p.kind}</p>
                <h3 className="mt-2 font-display text-2xl">{p.title}</h3>
                <p className="mt-1 text-sm text-muted">{p.body}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how" className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 id="how" className="font-display text-3xl">How joining works</h2>
          <ol className="mt-5 flex flex-col gap-4">
            {[
              ['Apply', 'Tell us about your work and what you want from Indie Film Lab.'],
              ['Personal review', 'Joseph reads every application himself. Applying never grants access on its own.'],
              ['Decision', 'You will be approved, asked for more information, or declined, and told either way.'],
            ].map(([title, body], i) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-projector/40 font-display text-projector">{i + 1}</span>
                <span><span className="block font-medium">{title}</span><span className="block text-sm text-muted">{body}</span></span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <div className="flex items-center gap-2"><h2 className="font-display text-3xl">From members</h2><MockBadge>Sample quotes</MockBadge></div>
          <ul className="mt-5 flex flex-col gap-4">
            {testimonials.map((t) => (
              <li key={t.quote}>
                <Card className="p-5">
                  <blockquote className="font-display text-2xl leading-snug">"{t.quote}"</blockquote>
                  <p className="mt-2 text-xs text-muted">{t.who}</p>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="lab-feed" className="flex flex-col gap-5">
        <h2 id="lab-feed" className="font-display text-3xl">Lab discussions</h2>
        {isLabMember ? (
          <>
            <SharePrompt defaultAudience={LAB_SPACE_ID} label="Share with Lab members…" />
            {labPosts?.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
          </>
        ) : (
          <div className="flex items-center gap-4 rounded-[var(--radius-card)] border border-dashed border-projector/30 p-6">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-projector-soft text-projector"><Icon name="lock" /></span>
            <p className="text-sm text-muted">Lab discussions, workshop recordings and challenge submissions are for approved members only.</p>
          </div>
        )}
      </section>
    </div>
  );
}
