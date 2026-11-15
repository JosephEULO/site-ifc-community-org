import { useState } from 'react';
import clsx from 'clsx';
import { RichText } from '@/features/richtext';
import { saveProfileLayout } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getCategory, rankedRoleLabels } from '@/core/taxonomy';
import { DEFAULT_PROFILE_LAYOUT, moveAcross, moveWithin, normalizeLayout, sameLayout, sectionLabel, type ProfileColumn, type ProfileLayout, type ProfileSectionId } from '@/core/profile/layout';
import type { Member } from '@/core/types';
import type { FeedItem } from '@/core/api/mockApi';
import { Button, Card, EmptyState, Reveal } from '@/design-system';
import { Errors } from '../admin/AdminDialog';
import { PortfolioView } from './portfolio/PortfolioView';
import { PostCard } from '../feed/PostCard';
import { ProfileLinkIcons } from './SocialIcon';

const SLOT_NAMES = ['Primary', 'Secondary', 'Third'];

/**
 * A profile's sections in two columns, in the order the member chose (Joey, 2026-11-14). The member, moderators and the
 * Super Admin can arrange them: up and down within a column, or across to the other column. Buttons rather than
 * dragging, so it works the same with a mouse, a finger, a keyboard or a screen reader.
 */
export function ProfileSections({ member, isOwner, posts, canArrange, onSaved }: {
  member: Member; isOwner: boolean; posts: FeedItem[]; canArrange: boolean; onSaved: () => void;
}) {
  const { viewer } = useViewer();
  const saved = normalizeLayout(member.layout ?? DEFAULT_PROFILE_LAYOUT);
  const [draft, setDraft] = useState<ProfileLayout | null>(null);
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
            <h2 className="font-display text-3xl">Roles</h2>
            <ol className="mt-3 flex flex-col gap-3">
              {ranked.map(({ role, label }, i) => (
                <li key={role.id} className="flex items-center justify-between gap-3">
                  <span>
                    <span className={i === 0 ? 'text-lg font-semibold text-tungsten' : 'text-sm'}>{label}</span>
                    <span className="block text-xs text-muted">{getCategory(role.categoryId)?.label}</span>
                  </span>
                  <span className="text-[11px] uppercase tracking-wider text-muted">{SLOT_NAMES[i]}</span>
                </li>
              ))}
            </ol>
            {(member.skills?.length ?? 0) > 0 && (
              <>
                <h3 className="mt-5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Skills</h3>
                <ul aria-label="Skills" className="mt-2 flex flex-wrap gap-2">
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
            <h2 className="font-display text-3xl">About</h2>
            <RichText text={member.bio} size="sm" className="mt-2 text-text/90" />
            {member.fictional && <p className="mt-3 text-xs text-muted">Fictional demo profile.</p>}
          </Card>
        );
      case 'links':
        if (!member.links?.length) return arranging ? <Card as="section" className="p-5"><h2 className="font-display text-3xl">Links</h2><p className="mt-2 text-sm text-muted">No links yet. This section shows once there are some.</p></Card> : null;
        return (
          <Card as="section" aria-labelledby="links" className="p-5">
            <h2 id="links" className="font-display text-3xl">Links</h2>
            <ProfileLinkIcons links={member.links} />
          </Card>
        );
      case 'portfolio':
        return (
          <section aria-labelledby="portfolio">
            <h2 id="portfolio" className="mb-4 font-display text-3xl">Portfolio</h2>
            <PortfolioView member={member} isOwner={isOwner} />
          </section>
        );
      case 'posts':
        return (
          <section aria-labelledby="posts" className="flex flex-col gap-5">
            <h2 id="posts" className="font-display text-3xl">Recent posts</h2>
            {posts.length === 0 && <EmptyState title="Nothing shared here yet" />}
            {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
          </section>
        );
    }
  };

  const column = (col: ProfileColumn) => {
    const Tag = col === 'side' ? 'aside' : 'div';
    return (
    <Tag className={clsx('flex min-w-0 flex-col', col === 'side' ? 'gap-5' : 'gap-8')} {...(col === 'side' ? { 'aria-label': 'About this member' } : {})}>
      {layout[col].map((id, i) => {
        const content = body(id);
        if (!content) return null;
        if (!arranging) return <div key={id}>{content}</div>;
        const name = sectionLabel(id);
        return (
          <div key={id} className="rounded-[var(--radius-card)] border border-dashed border-tungsten/60 p-2">
            <div role="group" aria-label={`Move ${name}`} className="mb-2 flex flex-wrap items-center gap-1 text-xs">
              <span className="label-caps mr-auto px-1 text-tungsten">{name}</span>
              <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={i === 0} onClick={() => setDraft(moveWithin(layout, id, -1))}>Up<span className="sr-only">: {name}</span></Button>
              <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={i === layout[col].length - 1} onClick={() => setDraft(moveWithin(layout, id, 1))}>Down<span className="sr-only">: {name}</span></Button>
              <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setDraft(moveAcross(layout, id))}>
                {col === 'side' ? 'To main column' : 'To side column'}<span className="sr-only">: {name}</span>
              </Button>
            </div>
            <div className="pointer-events-none opacity-90" inert>{content}</div>
          </div>
        );
      })}
      {arranging && layout[col].length === 0 && <p className="rounded-[var(--radius-card)] border border-dashed border-line p-6 text-center text-sm text-muted">Nothing in this column yet.</p>}
    </Tag>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {canArrange && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {arranging ? (
            <>
              <p className="mr-auto text-sm text-muted">Move sections up, down or to the other column, then save.{!isOwner && ' The change is noted in the Audit log with your name.'}</p>
              <Button type="button" variant="ghost" onClick={() => setDraft(DEFAULT_PROFILE_LAYOUT)} disabled={sameLayout(layout, DEFAULT_PROFILE_LAYOUT)}>Reset</Button>
              <Button type="button" variant="ghost" onClick={() => { setDraft(null); setErrors([]); }}>Cancel</Button>
              <Button type="button" onClick={save} disabled={pending || sameLayout(layout, saved)}>Save layout</Button>
            </>
          ) : (
            <Button type="button" variant="secondary" onClick={() => setDraft(saved)}>Arrange sections</Button>
          )}
        </div>
      )}
      <Errors errors={errors} />
      <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        {column('side')}
        {column('main')}
      </div>
    </div>
  );
}
