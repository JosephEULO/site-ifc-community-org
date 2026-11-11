import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { updateProfile } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { portfolioSections, portfolioSectionsFor } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { Button, ButtonLink, EmptyState, MockBadge, PageHeader } from '@/design-system';
import { PortfolioSectionEditor } from '../portfolio/PortfolioEditor';
import { RoleSlotPicker } from '../roles/RoleSlotPicker';
import { BasicsFields } from './BasicsFields';
import { basicsFrom, useProfileDraft } from './useProfileDraft';

export function ProfileEditorPage() {
  const { viewer } = useViewer();
  if (!viewer.member) {
    return (
      <EmptyState page title="Join to create your profile" action={<ButtonLink to="/join">Join the Collective</ButtonLink>}>
        Profiles are for Collective members. Membership is free.
      </EmptyState>
    );
  }
  return <Editor key={viewer.member.id} member={viewer.member} />;
}

function Editor({ member }: { member: Member }) {
  const { viewer } = useViewer();
  const draft = useProfileDraft({ basics: basicsFrom(member), roles: member.roles, portfolio: member.portfolio });
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const bumpStore = useSession((s) => s.bumpStore);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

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
      <PageHeader eyebrow="Your profile" title="Edit Profile" actions={<MockBadge>Saved in this browser only</MockBadge>}>
        One profile follows you across the whole Collective, including Indie Film Lab if you join it.
      </PageHeader>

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

      <section aria-labelledby="portfolio-h" className="flex flex-col gap-4">
        <div>
          <h2 id="portfolio-h" className="font-display text-3xl">Portfolio</h2>
          <p className="mt-1 text-sm text-muted">These sections come from your roles, primary role first. Everything here is optional.</p>
        </div>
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

      {submitErrors.length > 0 && (
        <div role="alert" className="border border-danger/50 bg-danger/10 p-4 text-sm">
          <p className="font-medium text-danger">Your profile wasn't saved:</p>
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
