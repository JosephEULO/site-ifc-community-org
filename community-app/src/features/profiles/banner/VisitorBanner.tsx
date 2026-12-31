/**
 * What a signed-out visitor sees at the top of a members-only profile, in the blended banner's look (kit feature
 * profile_banner_blend, off to start). The same facts as the card it stands in for: picture, name, role, handle, city and
 * year. No connections, faces, badges or laurels: none of that reaches a visitor (the data service sends it to members only).
 */
import clsx from 'clsx';
import { useT } from '@/core/i18n';
import { usePhone } from '@/core/useMediaQuery';
import { rankedRoleLabels } from '@/core/taxonomy';
import { shortRoleTitle } from '@/core/taxonomy/shortTitles';
import type { Member } from '@/core/types';
import { AiBadge, Icon, Pill, pictureStyle, showsAiTag, UploadedPicture } from '@/design-system';
import { FoundingMemberBadge } from '@/features/badges/FoundingMemberBadge';

export function VisitorBanner({ member, fallbackBanner }: { member: Member; fallbackBanner?: string }) {
  const { t } = useT('studioProfile');
  const { t: tp } = useT('profiles');
  const phone = usePhone();
  const roles = rankedRoleLabels(member.roles).map((r) => (phone ? shortRoleTitle(r.label) ?? r.label : r.label));
  const src = member.banner.src || fallbackBanner;
  return (
    <section aria-label={tp('BannerV2.label', { name: member.displayName })} data-profile-banner="visitor" className="relative overflow-hidden rounded-[14px] bg-[#0d0d0f] text-white">
      {src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" style={member.banner.src ? pictureStyle(member.banner) : undefined} />}
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(2,6,23,.9) 0%, rgba(2,6,23,.7) 50%, rgba(2,6,23,.25) 100%), linear-gradient(180deg, rgba(13,13,15,0) 30%, rgba(13,13,15,.8) 100%)' }} />
      <div className="relative flex items-center gap-3.5 px-4 pb-[18px] pt-[52px] sm:items-end sm:gap-6 sm:px-7 sm:pb-6 sm:pt-[72px]">
        {member.showAvatar !== false && (
          <div data-page-picture className="relative grid size-[76px] shrink-0 place-items-center overflow-hidden rounded-[16px] border-[3px] border-[#EAB308] sm:size-[148px] sm:rounded-[20px]"
            style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
            <span aria-hidden className={clsx('font-display text-white/90', phone ? 'text-2xl' : 'text-4xl')}>{member.displayName.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
            <UploadedPicture still={member.avatar} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h1 data-keep-title className="break-words font-display text-[30px] font-semibold leading-[1.05] sm:text-[46px]">{member.displayName}{showsAiTag(member) && <AiBadge className="ms-2 align-middle text-xs" />}</h1>
          {roles.length > 0 && <p className="text-[15px] font-medium text-[#fcc01a] sm:text-[17px]"><span className="sr-only">{t('Header.roles')}</span>{roles.join(' • ')}</p>}
          <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-[#cbd0d8] sm:text-sm">
            <span>@{member.handle}</span>
            {member.location && <span className="inline-flex items-center gap-1"><Icon name="pin" className="size-3.5" />{member.location}</span>}
            {member.joinedYear > 0 && <span>{t('Header.since', { year: member.joinedYear })}</span>}
          </p>
          <div className="flex flex-wrap gap-2 empty:hidden">
            {member.platformRole === 'moderator' && <Pill tone="neutral">{t('Header.moderator')}</Pill>}
            <FoundingMemberBadge member={member} />
          </div>
        </div>
      </div>
    </section>
  );
}
