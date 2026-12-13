import { useState } from 'react';
import { cleanLinks, linkProblems, type ProfileLink } from '@/core/profile/links';
import { basicsSchema, type ProfileBasics, type ProfileWrite } from '@/core/profile/schema';
import { roleSelectionSchemaFor } from '@/core/taxonomy';
import type { Member, PortfolioEntry, RoleSelection } from '@/core/types';

export const emptyBasics: ProfileBasics = { displayName: '', handle: '', pronouns: '', title: '', location: '', bio: '', openToCollaborate: true };

export function basicsFrom(member: Member): ProfileBasics {
  return {
    displayName: member.displayName,
    handle: member.handle,
    pronouns: member.pronouns ?? '',
    title: member.title ?? '',
    location: member.location,
    bio: member.bio,
    openToCollaborate: member.openToCollaborate,
  };
}

/** Form state for a profile, validated with the same schemas the mock API enforces. */
export function useProfileDraft(initial: { basics: ProfileBasics; roles: RoleSelection[]; portfolio: Record<string, PortfolioEntry[]>; links?: ProfileLink[] }) {
  const [basics, setBasics] = useState(initial.basics);
  const [roles, setRoles] = useState(initial.roles);
  const [portfolio, setPortfolio] = useState(initial.portfolio);
  const [links, setLinks] = useState<ProfileLink[]>(initial.links ?? []);

  const basicsResult = basicsSchema.safeParse(basics);
  const basicsErrors: Partial<Record<keyof ProfileBasics, string>> = {};
  if (!basicsResult.success) {
    for (const issue of basicsResult.error.issues) {
      const key = issue.path[0] as keyof ProfileBasics;
      basicsErrors[key] ??= issue.message;
    }
  }
  // Roles the member already held stay valid even if the super-admin has since retired them.
  const [keep] = useState(() => initial.roles.map((r) => r.roleId));
  const rolesResult = roleSelectionSchemaFor(keep).safeParse(roles);
  const rolesError = rolesResult.success ? undefined : rolesResult.error.issues[0]?.message;

  const write: ProfileWrite = { ...basics, roles, portfolio, links };
  const linkErrors = linkProblems(cleanLinks(links));
  return { basics, setBasics, roles, setRoles, portfolio, setPortfolio, links, setLinks, linkErrors, basicsErrors, rolesError, write };
}
