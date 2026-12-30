import { useState } from 'react';
import clsx from 'clsx';
import { saveProfileLayout } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { categoryText, getCategory, rankedRoleLabels, showAsText } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import { DEFAULT_PROFILE_LAYOUT, moveAcross, moveWithin, normalizeLayout, sameLayout, sectionLabel, type ProfileColumn, type ProfileLayout, type ProfileSectionId } from '@/core/profile/layout';
import type { Member } from '@/core/types';
import type { FeedItem } from '@/core/api/mockApi';
import { Button, ButtonLink, Card, EmptyState, Reveal } from '@/design-system';
import { Errors } from '../admin/AdminDialog';
import { PortfolioView } from './portfolio/PortfolioView';
import { PostCard } from '../feed/PostCard';
import { ProfileLinkIcons } from './SocialIcon';
import { ProfileSectionDnd, SortableColumn, SortableSection, useArrangeLayout } from './ProfileSectionDnd';
import { TranslatedRichText } from '@/features/languages/Translated';

const SLOT_KEYS = ['primary', 'secondary', 'third'] as const;

/**
 * A profile's sections in two columns, in the order the member chose (Joey, 2026-11-14), which everyone who views the
 * profile sees. The member, moderators and the Super Admin can arrange them: drag a section by its handle (Joey, Nov 16:
 * "Yes, draggable"; mouse, touch or keyboard), or use Up, Down and the other-column button, which work the same with a
 * finger on a phone or a screen reader. "Reset to default" goes back to the usual order. A moderator's change goes in
 * the Audit log, like other profile edits.
 */
export function ProfileSections({ member, isOwner, posts, canArrange, onSaved, startArranging = false }: {
  member: Member; isOwner: boolean; posts: FeedItem[]; canArrange: boolean; onSaved: () => void;
  /** Opened from the profile editor's "Arrange sections" link. */
  startArranging?: boolean;
}) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const sectionName = (id: ProfileSectionId) => t(`ProfileSections.names.${id}`, { defaultValue: sectionLabel(id) });
  const saved = normalizeLayout(member.layout ?? DEFAULT_PROFILE_LAYOUT);
  const [draft, setDraft] = useState<ProfileLayout | null>(canArrange && startArranging ? saved : null);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const layout = draft ?? saved;
  const arranging = draft !== null;

  async function save() {
    if (!draft) return;
    setPending(true);
    const res = await saveProfileLayout(viewer, member.id, draft);
    setPending(false);
    if (!res.ok) { setErrors(res.errors); return; }
    setErrors([]);
    setDraft(null);
    onSaved();
  }

  const body = (id: ProfileSectionId): React.ReactNode => {
    switch (id) {
      case 'roles': {
        const ranked = rankedRoleLabels(member.roles);
        return (
          <Card as="section" className="p-5">
            <h2 className="font-display text-3xl">{sectionName('roles')}</h2>
            <ol className="mt-3 flex flex-col gap-3">
              {ranked.map(({ role, label }, i) => (
                <li key={role.id} className="flex items-center justify-between gap-3">
                  <span>
                    <span className={i === 0 ? 'text-lg font-semibold text-tungsten' : 'text-sm'}>{showAsText(role.id, label)}</span>
                    <span className="block text-xs text-muted">{(() => { const c = getCategory(role.categoryId); return c ? categoryText(c) : null; })()}</span>
                  </span>
                  <span className="text-[11px] uppercase tracking-wider text-muted">{SLOT_KEYS[i] ? t(`ProfileSections.slots.${SLOT_KEYS[i]}`) : null}</span>
                </li>
              ))}
            </ol>
            {(member.skills?.length ?? 0) > 0 && (
              <>
                <h3 className="mt-5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('ProfileSections.skills')}</h3>
                <ul aria-label={t('ProfileSections.skills')} className="mt-2 flex flex-wrap gap-2">
                  {member.skills!.map((s) => <li key={s} className="rounded-full border border-tungsten/60 px-2.5 py-0.5 text-xs text-tungsten">{s}</li>)}
                </ul>
              </>
            )}
          </Card>
        );
      }
      case 'about':
        return (
          <Card as="section" className="p-5">
            <h2 className="font-display text-3xl">{sectionName('about')}</h2>
            <TranslatedRichText kind="profile" id={member.id} field="bio" text={member.bio} size="sm" className="mt-2 text-text/90" />
          </Card>
        );
      case 'links':
        if (!member.links?.length) {
          if (arranging) return <Card as="section" className="p-5"><h2 className="font-display text-3xl">{sectionName('links')}</h2><p className="mt-2 text-sm text-muted">{t('ProfileSections.noLinks')}</p></Card>;
          // On their own profile, a member with no links sees where to add them (Jerry's feedback via Tony, 2026-12-29):
          // the section is otherwise hidden, so the feature was easy to miss. Nobody else sees this prompt.
          if (!isOwner) return null;
          return (
            <Card as="section" aria-labelledby="links" className="flex flex-col items-start gap-3 p-5">
              <h2 id="links" className="font-display text-3xl">{sectionName('links')}</h2>
              <p className="text-sm text-muted">{t('ProfileSections.addLinksPrompt')}</p>
              <ButtonLink to="/me/edit#links-h" variant="secondary" size="sm">{t('ProfileSections.addLinks')}</ButtonLink>
            </Card>
          );
        }
        return (
          <Card as="section" aria-labelledby="links" className="p-5">
            <h2 id="links" className="font-display text-3xl">{sectionName('links')}</h2>
            <ProfileLinkIcons links={member.links} />
          </Card>
        );
      case 'portfolio':
        return (
          <section aria-labelledby="portfolio">
            <h2 id="portfolio" className="mb-4 font-display text-3xl">{sectionName('portfolio')}</h2>
            <PortfolioView member={member} isOwner={isOwner} />
          </section>
        );
      case 'posts':
        return (
          <section aria-labelledby="posts" className="flex flex-col gap-5">
            <h2 id="posts" className="font-display text-3xl">{sectionName('posts')}</h2>
            {posts.length === 0 && <EmptyState title={t('ProfileSections.nothingShared')} />}
            {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
          </section>
        );
    }
  };

  const column = (col: ProfileColumn) => {
    const Tag = col === 'side' ? 'aside' : 'div';
    const tagProps = col === 'side' ? { 'aria-label': t('ProfileSections.aboutMember') } : {};
    if (!arranging) {
      return (
        <Tag className={clsx('flex min-w-0 flex-col', col === 'side' ? 'gap-5' : 'gap-8')} {...tagProps}>
          {layout[col].map((id) => { const content = body(id); return content ? <div key={id}>{content}</div> : null; })}
        </Tag>
      );
    }
    return <Tag className="flex min-w-0 flex-col" {...tagProps}><ArrangeColumn col={col} layout={layout} body={body} setDraft={setDraft} /></Tag>;
  };

  return (
    <div className="flex flex-col gap-4">
      {canArrange && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {arranging ? (
            <>
              <p className="me-auto text-sm text-muted">{t('ProfileSections.arrangeHint')}{!isOwner && ` ${t('ProfileSections.auditNote')}`}</p>
              <Button type="button" variant="ghost" onClick={() => setDraft(DEFAULT_PROFILE_LAYOUT)} disabled={sameLayout(layout, DEFAULT_PROFILE_LAYOUT)}>{t('ProfileSections.reset')}</Button>
              <Button type="button" variant="ghost" onClick={() => { setDraft(null); setErrors([]); }}>{t('common:cancel')}</Button>
              <Button type="button" onClick={save} disabled={pending || sameLayout(layout, saved)}>{t('ProfileSections.saveLayout')}</Button>
            </>
          ) : (
            <Button type="button" variant="secondary" onClick={() => setDraft(saved)}>{t('ProfileSections.arrange')}</Button>
          )}
        </div>
      )}
      <Errors errors={errors} />
      {arranging ? (
        <ProfileSectionDnd layout={layout} onChange={setDraft} labelOf={(id) => sectionName(id as ProfileSectionId)}>
          <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
            {column('side')}
            {column('main')}
          </div>
        </ProfileSectionDnd>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
          {column('side')}
          {column('main')}
        </div>
      )}
    </div>
  );
}

/** One column while arranging, drawn in the held order during a drag. Sections with nothing to show still appear, so
 * they can be placed before they have content. */
function ArrangeColumn({ col, layout, body, setDraft }: {
  col: ProfileColumn; layout: ProfileLayout; body: (id: ProfileSectionId) => React.ReactNode; setDraft: (l: ProfileLayout) => void;
}) {
  const { t } = useT('profiles');
  const shown = useArrangeLayout(layout);
  const ids = shown[col];
  return (
    <SortableColumn id={col} ids={ids}>
      {ids.map((id, i) => (
        <SortableSection key={id} id={id} name={t(`ProfileSections.names.${id}`, { defaultValue: sectionLabel(id) })} place={t('ProfileSectionDnd.place', { n: i + 1, total: ids.length })}
          onUp={i > 0 ? () => setDraft(moveWithin(layout, id, -1)) : undefined}
          onDown={i < ids.length - 1 ? () => setDraft(moveWithin(layout, id, 1)) : undefined}
          across={{ label: col === 'side' ? t('ProfileSections.toMain') : t('ProfileSections.toSide'), go: () => setDraft(moveAcross(layout, id)) }}>
          {body(id) ?? <p className="p-3 text-sm text-muted">{t('ProfileSections.nothingYet')}</p>}
        </SortableSection>
      ))}
    </SortableColumn>
  );
}
