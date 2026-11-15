/**
 * The Overview tab of a Studio profile (Joey's mockup, 2026-11-15): About, Featured Work and Recent Projects on the
 * left; At a Glance, Roles & Skills and Links on the right. Each card shows only what the member really has; the
 * owner sees a short prompt where something is still empty.
 */
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { embedFromUrl } from '@/core/richtext';
import { linkLabel, type ProfileLink } from '@/core/profile/links';
import type { Member } from '@/core/types';
import { Icon, Still } from '@/design-system';
import { MediaEmbed, RichText } from '@/features/richtext';
import { iconKindFor, SocialIcon } from '@/features/profiles/SocialIcon';
import { PhotoImg, photoOr, Pill, StudioCard, toneFor, useStudioPhoto } from '../kit';
import { poolPhoto } from '../photos';
import { MiniIcon } from '../discover/bits';
import { reelsOf, skillsEditLink, skillsOf, type MemberProject, type ReelItem } from './profileData';

export type ProfileTabId = 'overview' | 'projects' | 'work' | 'credits' | 'skills' | 'activity' | 'admin';

/** A card title with an optional action on the right (a link, or a button that opens another tab). */
export function CardTitle({ id, children, action }: { id: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line pb-3">
      <h2 id={id} className="font-display text-[1.6rem] leading-tight">{children}</h2>
      {action}
    </div>
  );
}
const actionClass = 'inline-flex shrink-0 items-center gap-1 text-xs font-medium text-tungsten hover:underline';

function TabJump({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={actionClass} onClick={onClick}>{label} <Icon name="arrow" className="size-3.5" /></button>;
}

/** One reel: a real player when the link is YouTube, Vimeo or a video file, otherwise its still (as the classic page does). */
function ReelPlayer({ item }: { item: ReelItem }) {
  const video = item.entry.values.video?.trim();
  const embed = video ? embedFromUrl(video) : null;
  if (video && embed?.player === 'iframe') return <MediaEmbed url={video} className="my-0 rounded-lg" />;
  if (video && (video.startsWith('blob:') || embed?.player === 'video')) {
    return <video src={video} controls preload="metadata" className="block aspect-video w-full rounded-lg border border-line bg-black" aria-label={item.entry.values.title || 'Reel'} />;
  }
  return (
    <div className="relative overflow-hidden rounded-lg border border-line">
      <Still still={item.entry.still ?? { from: '#3a3226', to: '#0b0b0d', alt: item.entry.values.title || 'Reel' }} decorative className="aspect-video w-full" />
      <span aria-hidden className="absolute inset-0 grid place-items-center"><span className="grid size-14 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/40"><Icon name="play" className="ml-1 size-5" /></span></span>
      {item.entry.values.length && <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-xs tabular-nums text-white">{item.entry.values.length}</span>}
    </div>
  );
}

function FeaturedWork({ member, isOwner, onAll }: { member: Member; isOwner: boolean; onAll: () => void }) {
  const reels = reelsOf(member);
  const [i, setI] = useState(0);
  if (!reels.length) {
    if (!isOwner) return null;
    return (
      <StudioCard aria-labelledby="featured-work" className="flex flex-col gap-3 p-5">
        <CardTitle id="featured-work">Featured Work</CardTitle>
        <p className="text-sm text-text/85">Add a reel from YouTube or Vimeo and it plays here. <Link to="/me/edit" className="text-tungsten hover:underline">Add to your portfolio</Link></p>
      </StudioCard>
    );
  }
  const at = Math.min(i, reels.length - 1);
  const item = reels[at]!;
  const playable = Boolean(item.entry.values.video?.trim() && embedFromUrl(item.entry.values.video.trim()));
  const go = (d: number) => setI((at + d + reels.length) % reels.length);
  return (
    <StudioCard aria-labelledby="featured-work" className="flex flex-col gap-4 p-5" aria-roledescription="carousel">
      <CardTitle id="featured-work" action={<TabJump label="View all work" onClick={onAll} />}>Featured Work</CardTitle>
      <div className="flex items-center gap-3">
        {reels.length > 1 && <button type="button" onClick={() => go(-1)} className="hidden size-10 shrink-0 place-items-center rounded-full border border-line hover:border-tungsten hover:text-tungsten sm:grid"><MiniIcon name="chevronLeft" /><span className="sr-only">Previous reel</span></button>}
        <div className="grid min-w-0 flex-1 gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" aria-live="polite">
          <ReelPlayer item={item} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="font-display text-2xl leading-tight">{item.entry.values.title || 'Untitled reel'}</h3>
            <p className="text-sm text-text/85">{[item.section.label, item.entry.values.length].filter(Boolean).join(' • ')}</p>
            {!playable && <p className="text-xs text-text/85">Sample reel. Add a YouTube or Vimeo link to play it here.</p>}
          </div>
        </div>
        {reels.length > 1 && <button type="button" onClick={() => go(1)} className="hidden size-10 shrink-0 place-items-center rounded-full border border-line hover:border-tungsten hover:text-tungsten sm:grid"><MiniIcon name="chevronRight" /><span className="sr-only">Next reel</span></button>}
      </div>
      {reels.length > 1 && (
        <div className="flex justify-center gap-2">
          {reels.map((r, n) => (
            <button key={r.entry.id} type="button" aria-current={n === at} onClick={() => setI(n)} className={clsx('size-2.5 rounded-full', n === at ? 'bg-tungsten' : 'bg-text/40 hover:bg-text/70')}>
              <span className="sr-only">Reel {n + 1}: {r.entry.values.title}</span>
            </button>
          ))}
        </div>
      )}
    </StudioCard>
  );
}

export function ProjectTile({ item }: { item: MemberProject }) {
  const { project, role } = item;
  const photo = photoOr(project.still, useStudioPhoto(poolPhoto('project', project.id)));
  const to = `/${project.kind === 'Challenge' ? 'challenges' : 'projects'}/${project.id}`;
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <Link to={to} className="block h-28 overflow-hidden rounded-lg border border-line transition hover:border-tungsten/60"><PhotoImg photo={photo} /><span className="sr-only">{project.title}</span></Link>
      <h3 className="truncate text-sm font-medium"><Link to={to} className="hover:text-tungsten">{project.title}</Link></h3>
      <div className="flex flex-wrap gap-1.5">
        {project.stage && <Pill tone={toneFor(project.stage)}>{project.stage}</Pill>}
        {project.status === 'closed' && <Pill tone="neutral">Closed</Pill>}
      </div>
      <p className="truncate text-xs text-text/85">{role}</p>
    </li>
  );
}

function RecentProjects({ projects, onAll }: { projects: MemberProject[]; onAll: () => void }) {
  if (!projects.length) return null;
  return (
    <StudioCard aria-labelledby="recent-projects" className="flex flex-col gap-4 p-5">
      <CardTitle id="recent-projects" action={projects.length > 3 ? <TabJump label="View all projects" onClick={onAll} /> : undefined}>Recent Projects</CardTitle>
      <ul className="grid gap-4 sm:grid-cols-3">{projects.slice(0, 3).map((p) => <ProjectTile key={p.project.id} item={p} />)}</ul>
    </StudioCard>
  );
}

function Glance({ member }: { member: Member }) {
  const { roles } = skillsOf(member);
  const rows: { icon: React.ReactNode; label: string; value: string }[] = [
    ...(roles[0] ? [{ icon: <Icon name="projects" className="size-4" />, label: 'Primary', value: roles[0] }] : []),
    ...(roles.length > 1 ? [{ icon: <Icon name="users" className="size-4" />, label: 'Also', value: roles.slice(1).join(', ') }] : []),
    ...(member.location ? [{ icon: <MiniIcon name="pin" />, label: 'Based in', value: member.location }] : []),
    ...(member.pronouns ? [{ icon: <MiniIcon name="person" />, label: 'Pronouns', value: member.pronouns }] : []),
    ...(member.openToCollaborate ? [{ icon: <Icon name="globe" className="size-4" />, label: 'Open to', value: 'Collaborating' }] : []),
  ];
  return (
    <StudioCard aria-labelledby="at-a-glance" className="flex flex-col gap-3 p-5">
      <CardTitle id="at-a-glance">At a Glance</CardTitle>
      <dl className="flex flex-col gap-2.5 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start gap-3">
            <dt className="flex shrink-0 items-start gap-3 font-semibold"><span aria-hidden className="mt-0.5 text-text/85">{r.icon}</span>{r.label}:</dt>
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
  return (
    <>
      <StudioCard aria-labelledby="roles-card" className="flex flex-col gap-3 p-5">
        <CardTitle id="roles-card" action={editTo ? <Link to={`${editTo}#roles-h`} className={actionClass}>Edit<span className="sr-only"> roles</span></Link> : undefined}>Roles</CardTitle>
        {roles.length ? <ul className="flex flex-wrap gap-2">{roles.map((s, i) => <li key={s}><Pill tone={i === 0 ? 'goldSolid' : 'gold'} className="px-3 py-1 text-[13px]">{s}</Pill></li>)}</ul>
          : <p className="text-sm text-text/85">No roles chosen yet.</p>}
      </StudioCard>
      {(skills.length > 0 || editTo) && (
        <StudioCard aria-labelledby="skills-card" className="flex flex-col gap-3 p-5">
          <CardTitle id="skills-card" action={editTo ? <Link to={skillsEditLink(editTo)!} className={actionClass}>{skills.length ? 'Edit' : 'Add'}<span className="sr-only"> skills</span></Link> : undefined}>Skills</CardTitle>
          {skills.length ? <ul className="flex flex-wrap gap-2">{skills.map((s) => <li key={s}><Link to={`/members?skill=${encodeURIComponent(s)}`} title={`Members with ${s}`} className="rounded-full hover:brightness-125"><Pill tone="gold" className="px-3 py-1 text-[13px]">{s}</Pill></Link></li>)}</ul>
            : <p className="text-sm text-text/85">No skills listed yet.</p>}
        </StudioCard>
      )}
    </>
  );
}

function LinksCard({ links }: { links: ProfileLink[] }) {
  return (
    <StudioCard aria-labelledby="profile-links" className="flex flex-col gap-1 p-5">
      <CardTitle id="profile-links">Links</CardTitle>
      <ul className="flex flex-col divide-y divide-line" aria-label="Links">
        {links.map((l, n) => {
          const kind = iconKindFor(l);
          const label = kind === l.kind ? linkLabel(l.kind) : linkLabel(kind);
          const where = l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
          return (
            <li key={`${l.kind}-${n}`}>
              <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="flex items-center gap-3 py-3 text-sm transition hover:text-tungsten">
                <SocialIcon kind={kind} className="size-5 shrink-0" />
                <span className="w-24 shrink-0 font-medium">{label}</span>
                <span className="min-w-0 flex-1 truncate text-text/85">{where}</span>
                <MiniIcon name="external" className="size-4 text-text/85" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}

export function ProfileOverview({ member, isOwner, editTo, projects, onTab }: {
  member: Member; isOwner: boolean; editTo?: string; projects: MemberProject[]; onTab: (t: ProfileTabId) => void;
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="flex min-w-0 flex-col gap-5">
        <StudioCard aria-labelledby="about" className="flex flex-col gap-3 p-5">
          <CardTitle id="about">About</CardTitle>
          {member.bio.trim()
            ? <RichText text={member.bio} size="sm" className="text-[15px] text-text/90" />
            : <p className="text-sm text-text/85">{isOwner ? <>Say a little about yourself and your work. <Link to="/me/edit" className="text-tungsten hover:underline">Add a bio</Link></> : 'No bio yet.'}</p>}
          {member.fictional && <p className="text-xs text-text/85">Fictional demo profile.</p>}
        </StudioCard>
        <FeaturedWork member={member} isOwner={isOwner} onAll={() => onTab('work')} />
        <RecentProjects projects={projects} onAll={() => onTab('projects')} />
      </div>
      <aside aria-label="About this member" className="flex min-w-0 flex-col gap-5">
        <Glance member={member} />
        <RolesSkillsCard member={member} editTo={editTo} />
        {member.links && member.links.length > 0 && <LinksCard links={member.links} />}
      </aside>
    </div>
  );
}
