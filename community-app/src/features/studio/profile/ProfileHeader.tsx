/**
 * The top of a Studio profile (Joey's mockup, 2026-11-15): a breadcrumb, the cover across the top (the member's
 * own banner or slides, otherwise the Studio cover photo the Super Admin can replace), the member's photo in a
 * gold frame, their name, primary role, roles line, city and joining year, and Message, Edit profile and "More".
 */
import { ConnectButton } from '@/features/connections/ConnectButton';
import clsx from 'clsx';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { normalizeHero } from '@/core/hero';
import { profileCategory, rankedRoleLabels } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { AiBadge, Icon, showsAiTag, DropdownRoot } from '@/design-system';
import { AmbassadorBadge } from '@/features/billing/AmbassadorBadge';
import { FoundingMemberBadge } from '@/features/badges/FoundingMemberBadge';
import { InviteFriendsButton } from '@/features/billing/InviteFriendsButton';
import { MessageButton } from '@/features/collab/MessageButton';
import { HeroBanner } from '@/features/hero/HeroBanner';
import { outlineButton, PhotoImg, photoOr, Pill, StudioPhotoEdit, useStudioPhoto } from '../kit';
import { MemberPhoto, MiniIcon } from '../discover/bits';
import { useT } from '@/core/i18n';

/** The member's own cover (a banner picture or slides) when they have one. */
export function hasOwnCover(member: Member) {
  // Slides count only when they hold a real picture or video; empty gradient slides would just paint the header dark.
  return Boolean(member.banner.src) || normalizeHero(member.hero).slides.some((sl) => (sl.kind === 'video' ? Boolean(sl.videoUrl || sl.videoFile) : Boolean(sl.picture?.src)));
}

function Cover({ member, superAdmin }: { member: Member; superAdmin: boolean }) {
  const fallback = useStudioPhoto('profile-cover');
  const hero = normalizeHero(member.hero);
  const realSlides = hero.slides.some((sl) => (sl.kind === 'video' ? Boolean(sl.videoUrl || sl.videoFile) : Boolean(sl.picture?.src)));
  // Slides with real pictures or video play in the shared banner; a single banner picture uses PhotoImg, which
  // falls back to the Studio cover if that picture no longer loads.
  if (realSlides) return <HeroBanner banner={member.banner} hero={member.hero} label={member.displayName} showAdminNotes={superAdmin} decorative className="h-full" />;
  return <PhotoImg photo={photoOr(member.banner, fallback)} />;
}

/**
 * The "..." menu: Edit profile and Admin for the people allowed to use them. A Radix menu drawn in a portal, so the
 * header's rounded, clipped card can't cut it off (Joey, 2026-11-15: "fix this").
 */
function MoreMenu({ items }: { items: { key: string; label: string; to?: string; onSelect?: () => void }[] }) {
  const { t } = useT('studioProfile');
  if (!items.length) return null;
  const item = 'block w-full cursor-pointer rounded-md px-3 py-2 text-start text-sm text-text outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-tungsten';
  return (
    <DropdownRoot modal={false}>
      <Dropdown.Trigger className="grid size-11 place-items-center rounded-full border border-line bg-ink/60 text-text transition hover:border-tungsten hover:text-tungsten data-[state=open]:border-tungsten data-[state=open]:text-tungsten">
        <Icon name="more" className="size-5" /><span className="sr-only">{t('Header.more')}</span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} collisionPadding={12} aria-label={t('Header.more')} className="z-[60] min-w-52 rounded-lg border border-line bg-surface p-1 shadow-2xl shadow-black/60">
          {items.map((i) => i.to
            ? <Dropdown.Item key={i.key} asChild><Link to={i.to} className={item}>{i.label}</Link></Dropdown.Item>
            : <Dropdown.Item key={i.key} className={item} onSelect={() => i.onSelect?.()}>{i.label}</Dropdown.Item>)}
        </Dropdown.Content>
      </Dropdown.Portal>
    </DropdownRoot>
  );
}

export function ProfileHeader({ member, isOwner, canEditProfile, picturesTo, superAdmin, cardOnly = false }: {
  /** Where the banner and picture are changed (Edit Profile, Joey Nov 27), when this person may change them. */
  member: Member; isOwner: boolean; canEditProfile: boolean; picturesTo?: string; superAdmin: boolean; cardOnly?: boolean;
}) {
  const ranked = rankedRoleLabels(member.roles);
  const { t } = useT('studioProfile');
  const category = profileCategory(member.roles);
  const primaryPill = category?.label ?? ranked[0]?.label;
  const showPhoto = member.showAvatar !== false;
  const editTo = isOwner ? '/me/edit' : `/members/${member.handle}/edit`;
  const menu = [
    ...(!isOwner && canEditProfile ? [{ key: 'edit', label: t('Header.edit'), to: editTo }] : []),
    ...(picturesTo ? [{ key: 'admin', label: t('Header.admin'), to: picturesTo }] : []),
  ];
  const defaultCover = !hasOwnCover(member);

  return (
    <header className="relative isolate overflow-hidden rounded-xl border border-line">
      <div className="absolute inset-0 -z-10"><Cover member={member} superAdmin={superAdmin} /></div>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r rtl:bg-gradient-to-l from-ink/95 via-ink/55 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-ink/60 to-transparent" />

      {/* Words sit over the cover; clicks pass through to the cover's slide controls except on links and buttons. */}
      <div className="pointer-events-none flex flex-col gap-5 p-5 sm:p-7 [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        <nav aria-label={t('Header.breadcrumb')}>
          <ol className="flex flex-wrap items-center gap-2 text-sm text-text/85">
            <li>
              {isModuleOn('members')
                ? <Link to="/members" className="inline-flex items-center gap-1 hover:text-tungsten"><MiniIcon name="chevronLeft" className="size-3.5" />{t('Header.members')}</Link>
                : <span className="inline-flex items-center gap-1"><MiniIcon name="chevronLeft" className="size-3.5" />{t('Header.members')}</span>}
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="font-medium text-text">{member.displayName}</li>
          </ol>
        </nav>

        <div className="flex flex-col gap-5 md:flex-row md:items-end">
          {showPhoto && (
            <MemberPhoto member={member} className="size-36 shrink-0 rounded-[22%] border-2 border-tungsten shadow-xl sm:size-44" initialsClass="text-5xl" dotClass="size-6" dotPlace="bottom-1 end-1" />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h1 data-keep-title className="font-display text-4xl leading-tight sm:text-5xl">{member.displayName}{showsAiTag(member) && <AiBadge className="text-xs" />}</h1>
            <div className="flex flex-wrap items-center gap-2">
              {primaryPill && <Pill tone="gold" className="px-3.5 py-1 text-sm">{primaryPill}</Pill>}
              {member.platformRole === 'moderator' && <Pill tone="neutral">{t('Header.moderator')}</Pill>}
              <AmbassadorBadge memberId={member.id} />
              <FoundingMemberBadge member={member} />
            </div>
            {ranked.length > 0 && <p className="text-lg text-text"><span className="sr-only">{t('Header.roles')}</span>{ranked.map((r) => r.label).join(' • ')}</p>}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-text/85">
              {cardOnly && <span dir="ltr">@{member.handle}</span>}
              {member.location && <span className="inline-flex items-center gap-1.5"><MiniIcon name="pin" />{member.location}</span>}
              {member.joinedYear > 0 && <span className="inline-flex items-center gap-1.5"><Icon name="users" className="size-4" />{t('Header.since', { year: member.joinedYear })}</span>}
            </div>
          </div>
          {!cardOnly && (
            <div className="flex flex-wrap items-center gap-3">
              {isOwner && <Link to="/me/edit" className={outlineButton}>{t('Header.edit')}</Link>}
              {isOwner && <InviteFriendsButton />}
              {/* The usual Message button, dressed in the mockup's gold. */}
              {!isOwner && <ConnectButton member={member} className={clsx(outlineButton, 'px-5 py-2.5')} fallback={null} showConnected />}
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
      {defaultCover && <StudioPhotoEdit id="profile-cover" label={t('Header.coverPhoto')} className={clsx('absolute end-3 top-3')} />}
    </header>
  );
}
