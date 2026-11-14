import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getProfilePage, updateProfile } from '@/core/api';
import { canEditMemberProfile, canManageSignIn } from '@/core/permissions';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { portfolioSections, portfolioSectionsFor } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { Button, ButtonLink, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { PortfolioSectionEditor } from '../portfolio/PortfolioEditor';
import { RoleSlotPicker } from '../roles/RoleSlotPicker';
import { BasicsFields } from './BasicsFields';
import { SignInSection } from './SignInSection';
import { LinksFields } from './LinksFields';
import { ImportCredits } from './ImportCredits';
import { basicsFrom, useProfileDraft } from './useProfileDraft';

export function ProfileEditorPage() {
  const { handle } = useParams();
  const { viewer } = useViewer();
  if (handle && viewer.member && handle !== viewer.member.handle) return <StaffEditor handle={handle} />;
  if (!viewer.member) {
    return (
      <EmptyState page title="Join to create your profile" action={<ButtonLink to="/join">Join the Collective</ButtonLink>}>
        Profiles are for Collective members. Membership is free.
      </EmptyState>
    );
  }
  return <Editor key={viewer.member.id} member={viewer.member} />;
}

/** A moderator or the Super Admin editing someone else's profile (Joey, 2026-11-14). The server checks this again and logs the edit. */
function StaffEditor({ handle }: { handle: string }) {
  const { viewer, account } = useViewer();
  const { data: page, isLoading } = useQuery({ queryKey: ['member', handle, account.id], queryFn: () => getProfilePage(viewer, handle) });
  if (isLoading) return <Skeleton className="h-96" />;
  const member = page?.member;
  if (!member || !page.full) return <EmptyState page title="Member not found" action={<ButtonLink to="/members" variant="secondary">Browse members</ButtonLink>} />;
  if (!canEditMemberProfile(viewer, member)) {
    return <EmptyState page title="You can't edit this profile" action={<ButtonLink to={`/members/${member.handle}`} variant="secondary">Back to the profile</ButtonLink>}>Members edit their own profiles. Moderators and the Super Admin can edit members' profiles.</EmptyState>;
  }
  return <Editor key={member.id} member={member} />;
}

function Editor({ member }: { member: Member }) {
  const { viewer } = useViewer();
  const draft = useProfileDraft({ basics: basicsFrom(member), roles: member.roles, portfolio: member.portfolio, links: member.links });
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const bumpStore = useSession((s) => s.bumpStore);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isOwn = viewer.member?.id === member.id;

  const sections = portfolioSectionsFor(draft.roles);
  const hiddenWithContent = portfolioSections.filter(
    (s) => !sections.some((x) => x.id === s.id) && (draft.portfolio[s.id]?.length ?? 0) > 0,
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const result = await updateProfile(viewer, member.id, draft.write);
    setSaving(false);
    if (!result.ok) {
      setSubmitErrors(result.errors);
      return;
    }
    bumpStore();
    await queryClient.invalidateQueries();
    navigate(`/members/${result.value.handle}`);
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-10">
      {isOwn ? (
        <PageHeader eyebrow="Your profile" title="Edit Profile" actions={<MockBadge>Saved in this browser only</MockBadge>}>
          One profile follows you across the whole Collective, including Indie Film Lab if you join it.
        </PageHeader>
      ) : (
        <PageHeader eyebrow="Staff edit" title={`Edit ${member.displayName}'s profile`} actions={<MockBadge>Saved in this browser only</MockBadge>}>
          Your changes are saved to {member.displayName}'s profile and noted in the Audit log with your name. {canManageSignIn(viewer, member) ? 'Their sign-in tools are at the bottom.' : 'Their sign-in email and password stay theirs.'}
        </PageHeader>
      )}

      <section aria-labelledby="basics-h" className="flex flex-col gap-4">
        <h2 id="basics-h" className="font-display text-3xl">The basics</h2>
        <BasicsFields value={draft.basics} onChange={draft.setBasics} errors={draft.basicsErrors} />
      </section>

      <section aria-labelledby="roles-h" className="flex flex-col gap-4">
        <div>
          <h2 id="roles-h" className="font-display text-3xl">Professional roles</h2>
          <p className="mt-1 text-sm text-muted">Choose a primary role and up to two more, from Actor, Artist or Filmmaker. Every role you choose is searchable in the directory.</p>
        </div>
        <RoleSlotPicker value={draft.roles} onChange={draft.setRoles} error={draft.rolesError} />
      </section>

      <section aria-labelledby="links-h" className="flex flex-col gap-4">
        <div>
          <h2 id="links-h" className="font-display text-3xl">Links</h2>
          <p className="mt-1 text-sm text-muted">Your website, portfolio, IMDb page and social media, up to 8. They show on your profile to whoever can see it.</p>
        </div>
        <LinksFields value={draft.links} onChange={draft.setLinks} errors={draft.linkErrors} />
      </section>

      <section aria-labelledby="portfolio-h" className="flex flex-col gap-4">
        <div>
          <h2 id="portfolio-h" className="font-display text-3xl">Portfolio</h2>
          <p className="mt-1 text-sm text-muted">These sections come from your roles, primary role first. Everything here is optional.</p>
        </div>
        <ImportCredits links={draft.links} sections={sections} portfolio={draft.portfolio} onChange={draft.setPortfolio} />
        {sections.map((section) => (
          <PortfolioSectionEditor
            key={section.id}
            section={section}
            entries={draft.portfolio[section.id] ?? []}
            onChange={(next) => draft.setPortfolio({ ...draft.portfolio, [section.id]: next })}
          />
        ))}
        {hiddenWithContent.length > 0 && (
          <p className="border border-dashed border-line p-4 text-sm text-muted">
            Kept but hidden: {hiddenWithContent.map((s) => s.label).join(', ')}. These belong to roles you removed and come back if you add the role again.
          </p>
        )}
      </section>

      {!isOwn && canManageSignIn(viewer, member) && <SignInSection member={member} />}

      {submitErrors.length > 0 && (
        <div role="alert" className="border border-danger/50 bg-danger/10 p-4 text-sm">
          <p className="font-medium text-danger">{isOwn ? "Your profile wasn't saved:" : 'The profile wasn\'t saved:'}</p>
          <ul className="mt-2 list-disc pl-5 text-text/90">{submitErrors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      <div className="sticky bottom-20 z-30 flex flex-wrap items-center justify-end gap-3 border border-line bg-ink/95 p-3 backdrop-blur lg:bottom-4">
        <Link to={`/members/${member.handle}`} className="label-caps px-4 py-3 text-muted hover:text-text">Cancel</Link>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</Button>
      </div>
    </form>
  );
}
