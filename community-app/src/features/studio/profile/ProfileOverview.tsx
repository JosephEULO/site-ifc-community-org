/**
 * The Overview tab of a Studio profile (Joey's mockup, 2026-11-15): About, Featured Work and Recent Projects on the
 * left; At a Glance, Roles & Skills and Links on the right. Each card shows only what the member really has; the
 * owner sees a short prompt where something is still empty. The member, moderators and the Super Admin can arrange the
 * cards (Joey, Nov 16: "Yes, draggable"): drag by the handle, or Up, Down and the column button; everyone sees that order.
 */
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { embedFromUrl } from '@/core/richtext';
import { linkLabel, type ProfileLink } from '@/core/profile/links';
import type { Member } from '@/core/types';
import { Icon, Still } from '@/design-system';
import { MediaEmbed, ReelPopupTile, reelPlayable, useReelPopupOn } from '@/features/richtext';
import { MemberReels } from '@/features/profiles/portfolio/MemberReels';
import { ReelTitle } from '@/features/profiles/portfolio/ReelTitle';
import { iconKindFor, SocialIcon } from '@/features/profiles/SocialIcon';
import { PhotoImg, photoOr, Pill, StudioCard, toneFor, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { MiniIcon } from '../discover/bits';
import { reelsOf, skillsEditLink, skillsOf, type MemberProject, type ReelItem } from './profileData';
import { isModuleOn, saveProfileCardOrder } from '@/core/api';
import { portfolioSectionsFor, reelKindText, sectionText } from '@/core/taxonomy';
import { useViewer } from '@/core/auth/useViewer';
import { useAfterWrite } from '@/core/useAfterWrite';
import { cardLabel, DEFAULT_CARD_ORDER, isDefaultCardOrder, moveCardAcross, moveCardWithin, normalizeCardOrder, sameCardOrder, type CardId, type CardOrder } from '@/core/profile/cardOrder';
import { ProfileSectionDnd, SortableColumn, SortableSection, useArrangeLayout } from '@/features/profiles/ProfileSectionDnd';
import { stageText } from '../terms';
import { fmtList, t as tr, useT } from '@/core/i18n';
import { TranslatedRichText } from '@/features/languages/Translated';

export type ProfileTabId = 'overview' | 'projects' | 'work' | 'credits' | 'skills' | 'activity' | 'admin';

/** A card title with an optional action on the right (a link, or a button that opens another tab). */
export function CardTitle({ id, children, action }: { id: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
      <h2 id={id} className="font-display text-[1.6rem] leading-tight">{children}</h2>
      {action}
    </div>
  );
}
const actionClass = 'inline-flex shrink-0 items-center gap-1 text-xs font-medium text-tungsten hover:underline';

function TabJump({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={actionClass} onClick={onClick}>{label} <Icon name="arrow" className="size-3.5" /></button>;
}

/**
 * One reel: a real player when the link is YouTube, Vimeo or a video file, otherwise its still (as the classic page does).
 * With the reel_popup switch on (Joey, 2026-11-26), a playable reel is a picture that opens in a pop-up card, which
 * swipes to the member's other reels (the MemberReels around Featured Work, below).
 */
function ReelPlayer({ item }: { item: ReelItem }) {
  const video = item.entry.values.video?.trim();
  const embed = video ? embedFromUrl(video) : null;
  const playable = useReelPopupOn() ? reelPlayable(video) : null;
  if (playable) return <ReelPopupTile key={item.entry.id} id={item.entry.id} info={playable} title={item.entry.values.title || tr('studioProfile:Overview.reel')} still={item.entry.still} className="rounded-lg" />;
  if (video && embed?.player === 'iframe') return <MediaEmbed url={video} className="my-0 rounded-lg" />;
  if (video && (video.startsWith('blob:') || embed?.player === 'video')) {
    return <video src={video} controls preload="metadata" className="block aspect-video w-full rounded-lg border border-line bg-black" aria-label={item.entry.values.title || tr('studioProfile:Overview.reel')} />;
  }
  return (
    <div className="relative overflow-hidden rounded-lg border border-line">
      <Still still={item.entry.still ?? { from: '#3a3226', to: '#0b0b0d', alt: item.entry.values.title || tr('studioProfile:Overview.reel') }} decorative className="aspect-video w-full" />
      <span aria-hidden className="absolute inset-0 grid place-items-center"><span className="grid size-14 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/40"><Icon name="play" className="ms-1 size-5" /></span></span>
    </div>
  );
}

/** How many reels show at once: two across when the card is wide enough, one above the other when it isn't. */
const REELS_SHOWN = 2;

/**
 * One reel in Featured Work: the video, then "Night Shift (7:18)", then what it is (Joseph, Dec 31: the words go under the
 * video, a smaller title with the length beside it). The type is the one the member picked or wrote (switch video_types);
 * with none, or with the switch off, it is the section's name, as it always was.
 */
function FeaturedReel({ item }: { item: ReelItem }) {
  const { t } = useT('studioProfile');
  const { video, title, length } = item.entry.values;
  const kind = (isModuleOn('video_types') && reelKindText(item.entry.values)) || sectionText(item.section);
  const playable = Boolean(video?.trim() && embedFromUrl(video.trim()));
  return (
    <>
      <ReelPlayer item={item} />
      <h3 className="as-written mt-3 break-words text-sm font-medium"><ReelTitle title={title || t('Overview.untitled')} length={length} /></h3>
      <p className="as-written mt-0.5 break-words text-xs text-text/85">{kind}</p>
      {!playable && <p className="mt-1 text-xs text-text/85">{t('Overview.sample')}</p>}
    </>
  );
}

/**
 * Featured Work: two videos side by side with the words under each, and no arrows. A member with three or more reels gets
 * a dot for each pair, under the videos; "View all work" opens them all. With one reel, visitors see it larger and the
 * owner sees where a second one goes. The width that counts is the card's (a container query), not the screen's: the card
 * can be moved to the narrow column, and a folding phone changes width while the page is open.
 */
function FeaturedWork({ member, isOwner, onAll }: { member: Member; isOwner: boolean; onAll: () => void }) {
  const reels = reelsOf(member);
  const [page, setPage] = useState(0);
  const { t } = useT('studioProfile');
  if (!reels.length) {
    if (!isOwner) return null;
    return (
      <StudioCard aria-labelledby="featured-work" className="flex flex-col gap-3 p-5">
        <CardTitle id="featured-work">{t('Overview.featuredWork')}</CardTitle>
        <p className="text-sm text-text/85">{t('Overview.addReel')} <Link to="/me/edit" className="text-tungsten hover:underline">{t('Panels.addPortfolio')}</Link></p>
      </StudioCard>
    );
  }
  const pages = Math.ceil(reels.length / REELS_SHOWN);
  const at = Math.min(page, pages - 1);
  const shown = reels.slice(at * REELS_SHOWN, (at + 1) * REELS_SHOWN);
  const alone = reels.length === 1 && !isOwner;
  return (
    <StudioCard aria-labelledby="featured-work" className="flex flex-col gap-4 p-5" aria-roledescription={pages > 1 ? 'carousel' : undefined}>
      <CardTitle id="featured-work" action={<TabJump label={t('Overview.viewAllWork')} onClick={onAll} />}>{t('Overview.featuredWork')}</CardTitle>
      <div className="@container">
        <ul aria-live={pages > 1 ? 'polite' : undefined} className={clsx('grid gap-5', alone ? 'mx-auto max-w-3xl' : '@md:grid-cols-2')}>
          {shown.map((item) => <li key={item.entry.id} className="min-w-0"><FeaturedReel item={item} /></li>)}
          {reels.length === 1 && isOwner && (
            <li className="min-w-0">
              <Link to="/me/edit" className="grid min-h-16 w-full place-items-center rounded-lg border border-dashed border-line p-4 text-center text-sm text-text/85 hover:border-tungsten hover:text-tungsten @md:aspect-video">{t('Overview.addSecond')}</Link>
            </li>
          )}
        </ul>
      </div>
      {pages > 1 && (
        <div className="-my-2 flex flex-wrap justify-center">
          {Array.from({ length: pages }, (_, n) => (
            <button key={n} type="button" aria-current={n === at ? 'true' : undefined} onClick={() => setPage(n)} className="group grid size-11 place-items-center rounded-full">
              <span aria-hidden className={clsx('size-2.5 rounded-full', n === at ? 'bg-tungsten' : 'bg-text/40 group-hover:bg-text/70')} />
              <span className="sr-only">{t('Overview.reelPage', { n: n + 1, total: pages })}</span>
            </button>
          ))}
        </div>
      )}
    </StudioCard>
  );
}

export function ProjectTile({ item }: { item: MemberProject }) {
  const { project, role } = item;
  const { t } = useT('studioProfile');
  const photo = photoOr(project.still, useStudioPhoto(poolPhoto('project', project.id)));
  const to = `/${project.kind === 'Challenge' ? 'challenges' : 'projects'}/${project.id}`;
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <Link to={to} className="block h-28 overflow-hidden rounded-lg border border-line transition hover:border-tungsten/60"><PhotoImg photo={photo} /><span className="sr-only">{project.title}</span></Link>
      <h3 className="break-words text-sm font-medium"><Link to={to} className="hover:text-tungsten">{project.title}</Link></h3>
      <div className="flex flex-wrap gap-1.5">
        {project.stage && <Pill tone={toneFor(project.stage)}>{stageText(project.stage)}</Pill>}
        {project.status === 'closed' && <Pill tone="neutral">{t('Overview.closed')}</Pill>}
      </div>
      <p className="break-words text-xs text-text/85">{item.owner ? t('Overview.owner') : role}</p>
    </li>
  );
}

function RecentProjects({ projects, onAll }: { projects: MemberProject[]; onAll: () => void }) {
  const { t } = useT('studioProfile');
  if (!projects.length) return null;
  return (
    <StudioCard aria-labelledby="recent-projects" className="flex flex-col gap-4 p-5">
      <CardTitle id="recent-projects" action={projects.length > 3 ? <TabJump label={t('Overview.viewAllProjects')} onClick={onAll} /> : undefined}>{t('Overview.recentProjects')}</CardTitle>
      <ul className="grid gap-4 sm:grid-cols-3">{projects.slice(0, 3).map((p) => <ProjectTile key={p.project.id} item={p} />)}</ul>
    </StudioCard>
  );
}

function Glance({ member }: { member: Member }) {
  const { roles } = skillsOf(member);
  const { t } = useT('studioProfile');
  const rows: { icon: React.ReactNode; label: string; value: string }[] = [
    ...(roles[0] ? [{ icon: <Icon name="projects" className="size-4" />, label: t('Overview.primary'), value: roles[0] }] : []),
    ...(roles.length > 1 ? [{ icon: <Icon name="users" className="size-4" />, label: t('Overview.also'), value: fmtList(roles.slice(1)) }] : []),
    ...(member.location ? [{ icon: <MiniIcon name="pin" />, label: t('Overview.basedIn'), value: member.location }] : []),
    ...(member.pronouns ? [{ icon: <MiniIcon name="person" />, label: t('Overview.pronouns'), value: member.pronouns }] : []),
    ...(member.openToCollaborate ? [{ icon: <Icon name="globe" className="size-4" />, label: t('Overview.openTo'), value: t('Overview.collaborating') }] : []),
  ];
  return (
    <StudioCard aria-labelledby="at-a-glance" className="flex flex-col gap-3 p-5">
      <CardTitle id="at-a-glance">{t('Overview.glance')}</CardTitle>
      <dl className="flex flex-col gap-2.5 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-wrap items-start gap-x-3">
            <dt className="flex shrink-0 items-start gap-3 font-semibold"><span aria-hidden className="mt-0.5 text-text/85">{r.icon}</span>{t('Overview.labelColon', { label: r.label })}</dt>
            <dd className="min-w-0 text-text/85">{r.value}</dd>
          </div>
        ))}
      </dl>
    </StudioCard>
  );
}

/** Roles and skills as two lists (Joey, 2026-11-15: skills are separate from roles). */
export function RolesSkillsCard({ member, editTo }: { member: Member; editTo?: string }) {
  const { roles, skills } = skillsOf(member);
  const { t } = useT('studioProfile');
  return (
    <>
      <StudioCard aria-labelledby="roles-card" className="flex flex-col gap-3 p-5">
        <CardTitle id="roles-card" action={editTo ? <Link to={`${editTo}#roles-h`} className={actionClass}>{t('Panels.edit')}<span className="sr-only">{t('Panels.srRoles')}</span></Link> : undefined}>{t('Panels.roles')}</CardTitle>
        {roles.length ? <ul className="flex flex-wrap gap-2">{roles.map((s, i) => <li key={s}><Pill tone={i === 0 ? 'goldSolid' : 'gold'} className="px-3 py-1 text-[13px]">{s}</Pill></li>)}</ul>
          : <p className="text-sm text-text/85">{t('Overview.noRoles')}</p>}
      </StudioCard>
      {(skills.length > 0 || editTo) && (
        <StudioCard aria-labelledby="skills-card" className="flex flex-col gap-3 p-5">
          <CardTitle id="skills-card" action={editTo ? <Link to={skillsEditLink(editTo)!} className={actionClass}>{skills.length ? t('Panels.edit') : t('Panels.add')}<span className="sr-only">{t('Panels.srSkills')}</span></Link> : undefined}>{t('Panels.skills')}</CardTitle>
          {skills.length ? <ul className="flex flex-wrap gap-2">{skills.map((s) => <li key={s}><Link to={`/members?skill=${encodeURIComponent(s)}`} title={t('Panels.membersWith', { skill: s })} className="rounded-full hover:brightness-125"><Pill tone="gold" className="px-3 py-1 text-[13px]">{s}</Pill></Link></li>)}</ul>
            : <p className="text-sm text-text/85">{t('Overview.noSkills')}</p>}
        </StudioCard>
      )}
    </>
  );
}

function LinksCard({ links }: { links: ProfileLink[] }) {
  const { t } = useT('studioProfile');
  return (
    <StudioCard aria-labelledby="profile-links" className="flex flex-col gap-1 p-5">
      <CardTitle id="profile-links">{t('Overview.links')}</CardTitle>
      <ul className="flex flex-col divide-y divide-line" aria-label={t('Overview.links')}>
        {links.map((l, n) => {
          const kind = iconKindFor(l);
          const label = kind === l.kind ? linkLabel(l.kind) : linkLabel(kind);
          const where = l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
          return (
            <li key={`${l.kind}-${n}`}>
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="flex items-center gap-3 py-3 text-sm transition hover:text-tungsten">
                <SocialIcon kind={kind} className="size-5 shrink-0" />
                <span className="w-24 shrink-0 break-words font-medium">{label}</span>
                <span className="min-w-0 flex-1 truncate text-text/85">{where}</span>
                <MiniIcon name="external" className="size-4 text-text/85" />
                <span className="sr-only">{t('Overview.newTab')}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}

export function ProfileOverview({ member, isOwner, editTo, projects, onTab, canArrange = false, startArranging = false, hideLinksOnPhone = false }: {
  member: Member; isOwner: boolean; editTo?: string; projects: MemberProject[]; onTab: (t: ProfileTabId) => void;
  /** Under 640px, no Links card: the new banner's link row shows the same links (profile_banner_v2). */
  hideLinksOnPhone?: boolean;
  /** The member, moderators and the Super Admin. */
  canArrange?: boolean;
  /** Opened from the profile editor's "Arrange sections" link. */
  startArranging?: boolean;
}) {
  const { t } = useT('studioProfile');
  const { viewer } = useViewer();
  const afterWrite = useAfterWrite();
  const saved = normalizeCardOrder(member.cardOrder ?? DEFAULT_CARD_ORDER);
  const [draft, setDraft] = useState<CardOrder | null>(canArrange && startArranging ? saved : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const order = draft ?? saved;
  const cards: Record<CardId, React.ReactNode> = {
    about: (
      <StudioCard aria-labelledby="about" className="flex flex-col gap-3 p-5">
        <CardTitle id="about">{t('Overview.about')}</CardTitle>
        {member.bio.trim()
          ? <TranslatedRichText kind="profile" id={member.id} field="bio" text={member.bio} size="sm" className="text-[15px] text-text/90" />
          : <p className="text-sm text-text/85">{isOwner ? <>{t('Overview.bioPrompt')} <Link to="/me/edit" className="text-tungsten hover:underline">{t('Overview.addBio')}</Link></> : t('Overview.noBio')}</p>}
      </StudioCard>
    ),
    work: <MemberReels member={member} sections={portfolioSectionsFor(member.roles)}><FeaturedWork member={member} isOwner={isOwner} onAll={() => onTab('work')} /></MemberReels>,
    projects: <RecentProjects projects={projects} onAll={() => onTab('projects')} />,
    glance: <Glance member={member} />,
    roles: <RolesSkillsCard member={member} editTo={editTo} />,
    links: member.links && member.links.length > 0 ? (hideLinksOnPhone && !draft ? <div className="max-sm:hidden" data-links-card><LinksCard links={member.links} /></div> : <LinksCard links={member.links} />) : null,
  };
  async function save() {
    if (!draft) return;
    setPending(true);
    const r = await saveProfileCardOrder(viewer, member.id, isDefaultCardOrder(draft) ? null : draft);
    setPending(false);
    if (!r.ok) return setError(r.errors[0] ?? t('Arrange.saveFailed'));
    setError(null);
    setDraft(null);
    await afterWrite();
  }
  const column = (col: 'main' | 'side') => {
    const Tag = col === 'side' ? 'aside' : 'div';
    const props = col === 'side' ? { 'aria-label': t('Overview.aside') } : {};
    if (!draft) return <Tag className="flex min-w-0 flex-col gap-5" {...props}>{order[col].map((id) => (cards[id] ? <div key={id} className="contents">{cards[id]}</div> : null))}</Tag>;
    return <Tag className="flex min-w-0 flex-col" {...props}><ArrangeCards col={col} order={draft} cards={cards} setDraft={setDraft} /></Tag>;
  };
  const grid = <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">{column('main')}{column('side')}</div>;
  return (
    <div className="flex flex-col gap-4">
      {canArrange && (
        <div className={clsx('flex flex-wrap items-center gap-2', draft ? 'rounded-xl border border-tungsten/50 bg-surface px-4 py-3 text-sm' : 'justify-end')} {...(draft ? { role: 'region', 'aria-label': t('Arrange.region') } : {})}>
          {draft ? (
            <>
              <p className="me-auto min-w-0 basis-64 break-words text-text/90">{t('Arrange.hint')}{!isOwner && ` ${t('Arrange.auditNote')}`}</p>
              {error && <p role="alert" className="w-full text-danger">{error}</p>}
              <button type="button" className="rounded-md border border-line px-3 py-1.5 hover:border-tungsten disabled:opacity-40" disabled={isDefaultCardOrder(draft)} onClick={() => setDraft(DEFAULT_CARD_ORDER)}>{t('Arrange.reset')}</button>
              <button type="button" className="rounded-md border border-line px-3 py-1.5 hover:border-tungsten" onClick={() => { setDraft(null); setError(null); }}>{t('common:cancel')}</button>
              <button type="button" className="rounded-md bg-tungsten px-3 py-1.5 font-semibold text-ink disabled:opacity-50" disabled={pending || sameCardOrder(draft, saved)} onClick={save}>{t('Arrange.save')}</button>
            </>
          ) : (
            <button type="button" className="label-caps inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-text transition hover:border-tungsten motion-reduce:transition-none" onClick={() => setDraft(saved)}>{t('Arrange.open')}</button>
          )}
        </div>
      )}
      {draft ? <ProfileSectionDnd layout={draft} onChange={setDraft} labelOf={cardLabel}>{grid}</ProfileSectionDnd> : grid}
    </div>
  );
}

/** One column while arranging, in the held order during a drag; an empty card still shows so it can be placed. */
function ArrangeCards({ col, order, cards, setDraft }: { col: 'main' | 'side'; order: CardOrder; cards: Record<CardId, React.ReactNode>; setDraft: (o: CardOrder) => void }) {
  const { t } = useT('studioProfile');
  const shown = useArrangeLayout(order);
  const ids = shown[col];
  return (
    <SortableColumn id={col} ids={ids} kind="cards">
      {ids.map((id, i) => (
        <SortableSection key={id} id={id} name={cardLabel(id)} place={tr('profiles:ProfileSectionDnd.place', { n: i + 1, total: ids.length })}
          onUp={i > 0 ? () => setDraft(moveCardWithin(order, id, -1)) : undefined}
          onDown={i < ids.length - 1 ? () => setDraft(moveCardWithin(order, id, 1)) : undefined}
          across={{ label: col === 'side' ? t('Arrange.toMain') : t('Arrange.toSide'), go: () => setDraft(moveCardAcross(order, id)) }}>
          {cards[id] ?? <p className="rounded-xl border border-line p-4 text-sm text-muted">{t('Arrange.nothingYet')}</p>}
        </SortableSection>
      ))}
    </SortableColumn>
  );
}
