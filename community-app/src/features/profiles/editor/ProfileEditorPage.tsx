import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { getProfilePage, isModuleOn, saveProfileSkills, updateProfile } from '@/core/api';
import { sameSkills } from '@/core/profile/skills';
import { canEditMemberProfile, canManageSignIn, isSuperAdmin } from '@/core/permissions';
import { useCurrentAddress } from '../currentAddress';
import { useViewer } from '@/core/auth/useViewer';
import { portfolioSections, portfolioSectionsFor, sectionText } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import type { Member } from '@/core/types';
import { Button, ButtonLink, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { PortfolioSectionEditor } from '../portfolio/PortfolioEditor';
import { RoleSlotPicker } from '../roles/RoleSlotPicker';
import { BasicsFields } from './BasicsFields';
import { SignInSection } from './SignInSection';
import { LinksFields } from './LinksFields';
import { SkillsField } from './SkillsField';
import { ImportCredits } from './ImportCredits';
import { PicturesSection } from './PicturesSection';
import { MemberSinceSection } from '../banner/MemberSince';
import { basicsFrom, useProfileDraft } from './useProfileDraft';
import { useAfterWrite } from '@/core/useAfterWrite';

export function ProfileEditorPage() {
  const { t } = useT('profiles');
  const { handle } = useParams();
  const { viewer } = useViewer();
  if (handle && viewer.member && handle !== viewer.member.handle) return <StaffEditor handle={handle} />;
  if (!viewer.member) {
    return (
      <EmptyState page title={t('ProfileEditorPage.joinTitle')} action={<ButtonLink to="/join">{t('ProfileEditorPage.joinCollective')}</ButtonLink>}>
        {t('ProfileEditorPage.joinBody')}
      </EmptyState>
    );
  }
  return <Editor key={viewer.member.id} member={viewer.member} />;
}

/** A moderator or the Super Admin editing someone else's profile (Joey, 2026-11-14). The server checks this again and logs the edit. */
function StaffEditor({ handle }: { handle: string }) {
  const { t } = useT('profiles');
  const { viewer, account } = useViewer();
  const { data: page, isLoading } = useQuery({ queryKey: ['member', handle, account.id], queryFn: () => getProfilePage(viewer, handle) });
  const movedTo = useCurrentAddress(page?.member);
  if (isLoading) return <Skeleton className="h-96" />;
  const member = page?.member;
  if (movedTo) return <Navigate to={movedTo} replace state={{ moved: true }} />;
  if (!member || !page.full) return <EmptyState page title={t('memberNotFound')} action={<ButtonLink to="/members" variant="secondary">{t('browseMembers')}</ButtonLink>} />;
  if (!canEditMemberProfile(viewer, member)) {
    return <EmptyState page title={t('ProfileEditorPage.cantEdit')} action={<ButtonLink to={`/members/${member.handle}`} variant="secondary">{t('ProfileEditorPage.backToProfile')}</ButtonLink>}>{t('ProfileEditorPage.cantEditBody')}</EmptyState>;
  }
  return <Editor key={member.id} member={member} />;
}

function Editor({ member }: { member: Member }) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const draft = useProfileDraft({ basics: basicsFrom(member), roles: member.roles, portfolio: member.portfolio, links: member.links });
  const [skills, setSkills] = useState<string[]>(member.skills ?? []);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const afterWrite = useAfterWrite();
  const navigate = useNavigate();
  const isOwn = viewer.member?.id === member.id;
  // "Edit" on a profile card opens the editor at its section (#skills-h, #roles-h).
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: 'start' });
  }, [hash]);

  const sections = portfolioSectionsFor(draft.roles);
  const hiddenWithContent = portfolioSections.filter(
    (s) => !sections.some((x) => x.id === s.id) && (draft.portfolio[s.id]?.length ?? 0) > 0,
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const result = await updateProfile(viewer, member.id, draft.write);
    if (!result.ok) {
      setSaving(false);
      setSubmitErrors(result.errors);
      return;
    }
    // Skills are their own list, saved on their own (Joey, 2026-11-15).
    if (!sameSkills(skills, member.skills ?? [])) {
      const saved = await saveProfileSkills(viewer, member.id, skills);
      if (!saved.ok) {
        setSaving(false);
        setSubmitErrors(saved.errors);
        return;
      }
    }
    setSaving(false);
    await afterWrite();
    navigate(`/members/${result.value.handle}`);
  }

  return (
    <div className="ifc-reading flex flex-col gap-10">
      {isOwn ? (
        <PageHeader eyebrow={t('ProfileEditorPage.ownEyebrow')} title={t('ProfileEditorPage.ownTitle')} actions={<MockBadge>{t('ProfileEditorPage.savedLocally')}</MockBadge>}>
          {t('ProfileEditorPage.ownIntro')}
        </PageHeader>
      ) : (
        <PageHeader eyebrow={t('ProfileEditorPage.staffEyebrow')} title={t('ProfileEditorPage.staffTitle', { name: member.displayName })} actions={<MockBadge>{t('ProfileEditorPage.savedLocally')}</MockBadge>}>
          {t('ProfileEditorPage.staffIntro', { name: member.displayName })} {canManageSignIn(viewer, member) ? t('ProfileEditorPage.staffSignInHere') : t('ProfileEditorPage.staffSignInTheirs')}
        </PageHeader>
      )}

      {/* Banner and picture save on their own, so they sit outside the profile form (Joey, Nov 27). */}
      <PicturesSection member={member} />

      {/* The year the new banner says they've been a member since: the Super Admin only (migration 0042). */}
      {isSuperAdmin(viewer) && isModuleOn('profile_banner_v2') && <MemberSinceSection member={member} />}

      <form onSubmit={save} noValidate className="flex flex-col gap-10">
        <section aria-labelledby="basics-h" className="flex flex-col gap-4">
          <h2 id="basics-h" className="font-display text-3xl">{t('ProfileEditorPage.basics')}</h2>
          <BasicsFields value={draft.basics} onChange={draft.setBasics} errors={draft.basicsErrors} member={member} />
        </section>

        {/* Links sit right after the basics so members find them (Jerry's feedback via Tony, 2026-12-29). */}
        <section aria-labelledby="links-h" className="flex flex-col gap-4">
          <div>
            <h2 id="links-h" className="scroll-mt-32 font-display text-3xl">{t('ProfileSections.names.links')}</h2>
            <p className="mt-1 text-sm text-muted">{t('ProfileEditorPage.linksIntro')}</p>
          </div>
          <LinksFields value={draft.links} onChange={draft.setLinks} errors={draft.linkErrors} />
        </section>

        <section aria-labelledby="roles-h" className="flex flex-col gap-4">
          <div>
            <h2 id="roles-h" className="scroll-mt-32 font-display text-3xl">{t('ProfileEditorPage.roles')}</h2>
            <p className="mt-1 text-sm text-muted">{t('ProfileEditorPage.rolesIntro')}</p>
          </div>
          <RoleSlotPicker value={draft.roles} onChange={draft.setRoles} error={draft.rolesError} />
        </section>

        <section aria-labelledby="skills-h" className="flex flex-col gap-4 scroll-mt-24">
          <div>
            <h2 id="skills-h" className="scroll-mt-32 font-display text-3xl">{t('ProfileSections.skills')}</h2>
            <p className="mt-1 text-sm text-muted">{t('ProfileEditorPage.skillsIntro')}</p>
          </div>
          <SkillsField value={skills} onChange={setSkills} roles={draft.roles} />
        </section>

        <section aria-labelledby="portfolio-h" className="flex flex-col gap-4">
          <div>
            <h2 id="portfolio-h" className="scroll-mt-32 font-display text-3xl">{t('ProfileSections.names.portfolio')}</h2>
            <p className="mt-1 text-sm text-muted">{t('ProfileEditorPage.portfolioIntro')}</p>
          </div>
          <ImportCredits links={draft.links} sections={sections} portfolio={draft.portfolio} onChange={draft.setPortfolio} />
          {sections.map((section) => (
            <PortfolioSectionEditor
              key={section.id}
              section={section}
              ownProfile={isOwn}
              entries={draft.portfolio[section.id] ?? []}
              onChange={(next) => draft.setPortfolio({ ...draft.portfolio, [section.id]: next })}
            />
          ))}
          {hiddenWithContent.length > 0 && (
            <p className="border border-dashed border-line p-4 text-sm text-muted">
              {t('ProfileEditorPage.keptHidden', { sections: hiddenWithContent.map((s) => sectionText(s)).join(', ') })}
            </p>
          )}
        </section>

        <section aria-labelledby="order-h" className="flex flex-col gap-2">
          <h2 id="order-h" className="font-display text-3xl">{t('ProfileEditorPage.orderTitle')}</h2>
          <p className="text-sm text-muted">{isOwn ? t('ProfileEditorPage.orderBodyOwn') : t('ProfileEditorPage.orderBodyStaff')}</p>
          <Link to={`/members/${member.handle}?arrange=1`} className="label-caps self-start border border-line px-4 py-2 text-text hover:border-tungsten hover:text-tungsten">{t('ProfileSections.arrange')}</Link>
        </section>

        {!isOwn && canManageSignIn(viewer, member) && <SignInSection member={member} />}

        {submitErrors.length > 0 && (
          <div role="alert" className="border border-danger/50 bg-danger/10 p-4 text-sm">
            <p className="font-medium text-danger">{isOwn ? t('ProfileEditorPage.notSavedOwn') : t('ProfileEditorPage.notSavedStaff')}</p>
            <ul className="mt-2 list-disc ps-5 text-text/90">{submitErrors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}

        <div className="sticky bottom-[calc(var(--ifc-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] z-30 flex flex-wrap items-center justify-end gap-3 border border-line bg-ink/95 p-3 backdrop-blur lg:bottom-4">
          <Link to={`/members/${member.handle}`} className="label-caps px-4 py-3 text-muted hover:text-text">{t('common:cancel')}</Link>
          <Button type="submit" disabled={saving}>{saving ? t('common:saving') : t('ProfileEditorPage.save')}</Button>
        </div>
      </form>
    </div>
  );
}
