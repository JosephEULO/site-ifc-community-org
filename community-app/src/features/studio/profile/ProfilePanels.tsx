/**
 * The other tabs of a Studio profile: Projects, Reels & Work, Credits, Skills & Roles and Activity. Each shows the
 * member's real portfolio, projects and posts with the app's usual renderers; the owner sees what's empty, with a
 * way to fill it.
 */
import { Link } from 'react-router';
import { tmdbNotice } from '@/core/profile/links';
import { getCategory, rankedRoleLabels, type PortfolioSectionDef } from '@/core/taxonomy';
import type { FeedItem } from '@/core/api/mockApi';
import type { Member } from '@/core/types';
import { EmptyState, Reveal } from '@/design-system';
import { PostCard } from '@/features/feed/PostCard';
import { MemberReels } from '@/features/profiles/portfolio/MemberReels';
import { sectionRenderers } from '@/features/profiles/portfolio/renderers';
import { Pill, StudioCard } from '../kit';
import { CardTitle, ProjectTile } from './ProfileOverview';
import { skillsEditLink, skillsOf, type MemberProject } from './profileData';
import { useT } from '@/core/i18n';

function OwnerPrompt({ children, to = '/me/edit', label }: { children: React.ReactNode; to?: string; label?: string }) {
  const { t } = useT('studioProfile');
  return <p className="text-sm text-text/85">{children} <Link to={to} className="text-tungsten underline-offset-4 hover:underline">{label ?? t('Panels.addPortfolio')}</Link></p>;
}

/** Portfolio sections drawn with the classic renderers inside Studio cards. */
export function PortfolioCards({ member, sections, emptyText }: { member: Member; sections: PortfolioSectionDef[]; emptyText: React.ReactNode }) {
  const { t } = useT('studioProfile');
  if (!sections.length) return <StudioCard className="p-5">{emptyText}</StudioCard>;
  return (
    <MemberReels member={member} sections={sections}>
    <div className="flex flex-col gap-5">
      {sections.map((section) => {
        const entries = member.portfolio[section.id] ?? [];
        const Renderer = sectionRenderers[section.layout];
        const titleId = `section-${section.id}`;
        return (
          <StudioCard key={section.id} aria-labelledby={titleId} className="flex flex-col gap-4 p-5">
            <CardTitle id={titleId}>{section.label}</CardTitle>
            {entries.length > 0 ? (
              <>
                <Renderer section={section} entries={entries} />
                {entries.some((e) => e.id.startsWith('tmdb-')) && <p className="text-xs text-text/85">{t('Panels.tmdb')} {tmdbNotice()}</p>}
              </>
            ) : <OwnerPrompt>{section.description}</OwnerPrompt>}
          </StudioCard>
        );
      })}
    </div>
    </MemberReels>
  );
}

export function ProjectsPanel({ projects, isOwner }: { projects: MemberProject[]; isOwner: boolean }) {
  const { t } = useT('studioProfile');
  return (
    <StudioCard aria-labelledby="all-projects" className="flex flex-col gap-4 p-5">
      <CardTitle id="all-projects">{t('Panels.projects')}</CardTitle>
      {projects.length
        ? <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{projects.map((p) => <ProjectTile key={p.project.id} item={p} />)}</ul>
        : isOwner ? <OwnerPrompt to="/projects" label={t('Panels.browseProjects')}>{t('Panels.projectsEmpty')}</OwnerPrompt> : null}
    </StudioCard>
  );
}

export function SkillsPanel({ member, isOwner, editTo }: { member: Member; isOwner: boolean; editTo?: string }) {
  const ranked = rankedRoleLabels(member.roles);
  const { skills, special, gear } = skillsOf(member);
  const skillsEdit = skillsEditLink(editTo);
  const { t } = useT('studioProfile');
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <StudioCard aria-labelledby="roles-ranked" className="flex flex-col gap-3 p-5">
        <CardTitle id="roles-ranked" action={editTo ? <Link to={editTo} className="text-xs font-medium text-tungsten hover:underline">{t('Panels.edit')}<span className="sr-only">{t('Panels.srRoles')}</span></Link> : undefined}>{t('Panels.roles')}</CardTitle>
        <ol className="flex flex-col gap-3">
          {ranked.map(({ role, label }, i) => (
            <li key={role.id} className="flex items-center justify-between gap-3">
              <span>
                <span className={i === 0 ? 'text-lg font-semibold text-tungsten' : 'text-sm'}>{label}</span>
                <span className="block text-xs text-text/85">{getCategory(role.categoryId)?.label}</span>
              </span>
              <span className="text-[11px] uppercase tracking-wider text-text/85">{i < 3 ? t(`Panels.slots.${i}`) : ''}</span>
            </li>
          ))}
        </ol>
      </StudioCard>
      <div className="flex flex-col gap-5">
        {(skills.length > 0 || isOwner) && (
          <StudioCard aria-labelledby="skills-list" className="flex flex-col gap-3 p-5">
            <CardTitle id="skills-list" action={skillsEdit ? <Link to={skillsEdit} className="text-xs font-medium text-tungsten hover:underline">{skills.length ? t('Panels.edit') : t('Panels.add')}<span className="sr-only">{t('Panels.srSkills')}</span></Link> : undefined}>{t('Panels.skills')}</CardTitle>
            {skills.length ? <ul className="flex flex-wrap gap-2">{skills.map((s) => <li key={s}><Link to={`/members?skill=${encodeURIComponent(s)}`} title={t('Panels.membersWith', { skill: s })} className="rounded-full hover:brightness-125"><Pill tone="gold" className="px-3 py-1 text-[13px]">{s}</Pill></Link></li>)}</ul>
              : <OwnerPrompt>{t('Panels.skillsPrompt')}</OwnerPrompt>}
          </StudioCard>
        )}
        {special.length > 0 && (
          <StudioCard aria-labelledby="special-skills-list" className="flex flex-col gap-3 p-5">
            <CardTitle id="special-skills-list">{t('Panels.special')}</CardTitle>
            <ul className="flex flex-wrap gap-2">{special.map((s) => <li key={s}><Pill tone="neutral" className="px-3 py-1 text-[13px]">{s}</Pill></li>)}</ul>
          </StudioCard>
        )}
        {gear.length > 0 && (
          <StudioCard aria-labelledby="gear-list" className="flex flex-col gap-3 p-5">
            <CardTitle id="gear-list">{t('Panels.equipment')}</CardTitle>
            <ul className="flex flex-wrap gap-2">{gear.map((s) => <li key={s}><Pill tone="neutral" className="px-3 py-1 text-[13px]">{s}</Pill></li>)}</ul>
          </StudioCard>
        )}
      </div>
    </div>
  );
}

export function ActivityPanel({ posts, isOwner }: { posts: FeedItem[]; isOwner: boolean }) {
  const { t } = useT('studioProfile');
  return (
    <section aria-labelledby="activity-title" className="flex flex-col gap-5">
      <h2 id="activity-title" className="font-display text-[1.6rem]">{t('Panels.recentPosts')}</h2>
      {posts.length === 0 && <EmptyState title={t('Panels.nothing')}>{isOwner ? t('Panels.nothingOwner') : undefined}</EmptyState>}
      {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
    </section>
  );
}
