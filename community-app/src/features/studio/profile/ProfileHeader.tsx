/**
 * The top of a Studio profile (Joey's mockup, 2026-11-15): a breadcrumb, the cover across the top (the member's
 * own banner or slides, otherwise the Studio cover photo the Super Admin can replace), the member's photo in a
 * gold frame, their name, primary role, roles line, city and joining year, and Message, Edit profile and "More".
 */
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { normalizeHero } from '@/core/hero';
import { profileCategory, rankedRoleLabels } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { AiBadge, Icon, showsAiTag } from '@/design-system';
import { AmbassadorBadge } from '@/features/billing/AmbassadorBadge';
import { MessageButton } from '@/features/collab/MessageButton';
import { HeroBanner } from '@/features/hero/HeroBanner';
import { outlineButton, PhotoImg, Pill, StudioPhotoEdit, useStudioPhoto } from '../kit';
import { MemberPhoto, MiniIcon } from '../discover/bits';

/** The member's own cover (a banner picture or slides) when they have one. */
export function hasOwnCover(member: Member) {
  return Boolean(member.banner.src) || normalizeHero(member.hero).slides.length > 0;
}

function Cover({ member, superAdmin }: { member: Member; superAdmin: boolean }) {
  const fallback = useStudioPhoto('profile-cover');
  if (hasOwnCover(member)) {
    return <HeroBanner banner={member.banner} hero={member.hero} label={member.displayName} showAdminNotes={superAdmin} decorative className="h-full" />;
  }
  return <PhotoImg photo={fallback} />;
}

/** The "..." menu: Edit profile and Admin for the people allowed to use them. */
function MoreMenu({ items }: { items: { key: string; label: string; to?: string; onSelect?: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  if (!items.length) return null;
  const item = 'block w-full px-4 py-2 text-left text-sm text-text hover:bg-surface-2 hover:text-tungsten';
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className="grid size-11 place-items-center rounded-full border border-line bg-ink/60 text-text transition hover:border-tungsten hover:text-tungsten"
      >
        <Icon name="more" className="size-5" /><span className="sr-only">More actions</span>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label="More actions" className="absolute right-0 top-full z-30 mt-2 min-w-44 overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-xl">
          {items.map((i) => i.to
            ? <Link key={i.key} role="menuitem" to={i.to} className={item} onClick={() => setOpen(false)}>{i.label}</Link>
            : <button key={i.key} type="button" role="menuitem" className={item} onClick={() => { setOpen(false); i.onSelect?.(); }}>{i.label}</button>)}
        </div>
      )}
    </div>
  );
}

export function ProfileHeader({ member, isOwner, canEditProfile, canAdmin, superAdmin, onAdmin, cardOnly = false }: {
  member: Member; isOwner: boolean; canEditProfile: boolean; canAdmin: boolean; superAdmin: boolean; onAdmin: () => void; cardOnly?: boolean;
}) {
  const ranked = rankedRoleLabels(member.roles);
  const category = profileCategory(member.roles);
  const primaryPill = category?.label ?? ranked[0]?.label;
  const showPhoto = member.showAvatar !== false;
  const editTo = isOwner ? '/me/edit' : `/members/${member.handle}/edit`;
  const menu = [
    ...(!isOwner && canEditProfile ? [{ key: 'edit', label: 'Edit profile', to: editTo }] : []),
    ...(canAdmin ? [{ key: 'admin', label: 'Admin: banner and picture', onSelect: onAdmin }] : []),
  ];
  const defaultCover = !hasOwnCover(member);

  return (
    <header className="relative isolate overflow-hidden rounded-xl border border-line">
      <div className="absolute inset-0 -z-10"><Cover member={member} superAdmin={superAdmin} /></div>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/80 to-ink/15" />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-ink/70 to-transparent" />

      {/* Words sit over the cover; clicks pass through to the cover's slide controls except on links and buttons. */}
      <div className="pointer-events-none flex flex-col gap-5 p-5 sm:p-7 [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        <nav aria-label="Breadcrumb">
          <ol className="flex items-center gap-2 text-sm text-text/85">
            <li>
              {isModuleOn('members')
                ? <Link to="/members" className="inline-flex items-center gap-1 hover:text-tungsten"><MiniIcon name="chevronLeft" className="size-3.5" />Members</Link>
                : <span className="inline-flex items-center gap-1"><MiniIcon name="chevronLeft" className="size-3.5" />Members</span>}
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="font-medium text-text">{member.displayName}</li>
          </ol>
        </nav>

        <div className="flex flex-col gap-5 md:flex-row md:items-end">
          {showPhoto && (
            <MemberPhoto member={member} className="size-36 shrink-0 rounded-2xl border-2 border-tungsten shadow-xl sm:size-44" initialsClass="text-5xl" />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h1 className="font-display text-4xl leading-tight sm:text-5xl">{member.displayName}{showsAiTag(member) && <AiBadge className="text-xs" />}</h1>
            <div className="flex flex-wrap items-center gap-2">
              {primaryPill && <Pill tone="gold" className="px-3.5 py-1 text-sm">{primaryPill}</Pill>}
              {member.platformRole === 'moderator' && <Pill tone="neutral">Moderator</Pill>}
              <AmbassadorBadge memberId={member.id} />
            </div>
            {ranked.length > 0 && <p className="text-lg text-text"><span className="sr-only">Roles: </span>{ranked.map((r) => r.label).join(' • ')}</p>}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-text/85">
              {cardOnly && <span>@{member.handle}</span>}
              {member.location && <span className="inline-flex items-center gap-1.5"><MiniIcon name="pin" />{member.location}</span>}
              {member.joinedYear > 0 && <span className="inline-flex items-center gap-1.5"><Icon name="users" className="size-4" />Member since {member.joinedYear}</span>}
            </div>
          </div>
          {!cardOnly && (
            <div className="flex flex-wrap items-center gap-3">
              {isOwner && <Link to="/me/edit" className={outlineButton}>Edit profile</Link>}
              {/* The usual Message button, dressed in the mockup's gold. */}
              {!isOwner && (
                <span className="[&>button]:rounded-lg [&>button]:border-0 [&>button]:bg-tungsten [&>button]:px-6 [&>button]:py-2.5 [&>button]:text-sm [&>button]:font-semibold [&>button]:text-ink [&>button:hover]:text-ink">
                  <MessageButton member={member} />
                </span>
              )}
              <MoreMenu items={menu} />
            </div>
          )}
        </div>
      </div>
      {defaultCover && <StudioPhotoEdit id="profile-cover" label="Default profile cover" className={clsx('absolute right-3 top-3')} />}
    </header>
  );
}
