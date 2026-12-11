/**
 * What the Studio profile reads from a member, split the way Joey's mockup shows it: reels and work, credits,
 * skills, and the projects they own or are on. Everything comes from the member's own data; nothing is added.
 */
import { useQuery } from '@tanstack/react-query';
import { getProjects, isModuleOn } from '@/core/api';
import { getProjectDetail } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { portfolioSectionsFor, rankedRoleLabels, type PortfolioSectionDef } from '@/core/taxonomy';
import type { Member, PortfolioEntry, ProjectPreview } from '@/core/types';

export const WORK_LAYOUTS = ['reel', 'media-grid', 'samples'] as const;

/** The member's portfolio sections of the given layouts: the filled ones, or every one for the owner (to fill in). */
export function sectionsOf(member: Member, layouts: readonly PortfolioSectionDef['layout'][], isOwner: boolean) {
  const sections = portfolioSectionsFor(member.roles).filter((s) => layouts.includes(s.layout));
  const filled = sections.filter((s) => (member.portfolio[s.id]?.length ?? 0) > 0);
  return { sections: isOwner ? sections : filled, filled };
}

export interface ReelItem { entry: PortfolioEntry; section: PortfolioSectionDef }

/** Every reel the member shared, from all their reel sections, primary role first. */
export function reelsOf(member: Member): ReelItem[] {
  return portfolioSectionsFor(member.roles)
    .filter((s) => s.layout === 'reel')
    .flatMap((section) => (member.portfolio[section.id] ?? []).map((entry) => ({ entry, section })));
}

/**
 * Their roles (ranked), their skills (Joey, 2026-11-15: skills are their own list, separate from roles), and the
 * special skills and gear listed in their portfolio (an actor's accents, a gaffer's kit).
 */
export function skillsOf(member: Member) {
  const roles = rankedRoleLabels(member.roles).map((r) => r.label);
  const chips = portfolioSectionsFor(member.roles).filter((s) => s.layout === 'chips');
  const special = chips.filter((s) => s.id !== 'equipment').flatMap((s) => (member.portfolio[s.id] ?? []).map((e) => e.values.item).filter(Boolean)) as string[];
  const gear = chips.filter((s) => s.id === 'equipment').flatMap((s) => (member.portfolio[s.id] ?? []).map((e) => e.values.item).filter(Boolean)) as string[];
  return { roles, skills: member.skills ?? [], special, gear };
}

/** Where the owner or staff edit the skills: the editor's Skills section. */
export const skillsEditLink = (editTo: string | undefined) => (editTo ? `${editTo}#skills-h` : undefined);

/** `owner` is true for the member's own projects (shown as "Owner" in the language on screen); `role` is their seat on the team. */
export interface MemberProject { project: ProjectPreview; role: string; owner?: boolean }

/** Projects and challenges the member owns or is on the team of (only while Projects is switched on). */
export function useMemberProjects(member: Member | undefined) {
  const { viewer, account } = useViewer();
  const on = isModuleOn('projects');
  return useQuery({
    queryKey: ['studio-profile', 'projects', member?.id, account.id],
    enabled: Boolean(member) && on,
    queryFn: async (): Promise<MemberProject[]> => {
      const all = await getProjects();
      const withTeams = await Promise.all(all.map(async (project) => ({ project, detail: await getProjectDetail(viewer, project.id) })));
      return withTeams.flatMap(({ project, detail }) => {
        if (project.ownerId === member!.id) return [{ project, role: '', owner: true }];
        const seat = detail.team.find((t) => t.member.id === member!.id);
        return seat ? [{ project, role: seat.role }] : [];
      });
    },
  });
}
