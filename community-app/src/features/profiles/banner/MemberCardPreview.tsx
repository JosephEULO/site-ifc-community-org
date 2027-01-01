/**
 * The member card preview from the banner's first link tile (owner-approved mockup): the member's tifc card, with the same
 * picture crop as the banner. When the card app's address is set (VITE_MEMBER_CARD_URL) it links to their card there,
 * in a new tab; until then it's the preview only.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useT } from '@/core/i18n';
import { lookImageStyle, type BannerLook } from '@/core/profileBanner';
import type { Member } from '@/core/types';
import { AiBadge, showsAiTag } from '@/design-system';
import { memberCardBaseUrl, memberCardUrl } from '../../memberCard/memberCard';

export function MemberCardPreview({ member, look, roles, meta, featured, onClose }: {
  member: Member; look: BannerLook; roles: string; meta: string; featured: string | null; onClose: () => void;
}) {
  const { t } = useT('profiles');
  const base = memberCardBaseUrl();
  const initials = member.displayName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex w-[min(94vw,26.25rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-2xl border border-line bg-surface p-3.5 text-text shadow-2xl">
          <Dialog.Title className="sr-only">{t('BannerV2.memberCardOf', { name: member.displayName })}</Dialog.Title>
          <Dialog.Description className="sr-only">{t('BannerV2.memberCardHelp')}</Dialog.Description>
          {/* The card itself keeps its own colors in both themes: it's the printed card's look. */}
          <div className="flex aspect-[392/240] flex-col justify-between rounded-[14px] border-2 border-[#EAB308] bg-[#0F172A] p-5 text-[#F8FAFC]">
            <div className="flex items-start justify-between">
              <span className="text-xs font-bold uppercase tracking-[0.12em] text-[#FACC15]">Indie Film Collective</span>
              <span className="text-[11px] text-[#CBD5E1]">{t('BannerV2.memberCard')}</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="relative grid size-[84px] shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-[#EAB308]" style={{ background: `linear-gradient(140deg, ${member.avatar.from}, ${member.avatar.to})` }}>
                <span aria-hidden className="font-display text-2xl text-white/90">{initials}</span>
                {member.avatar.src && <img src={member.avatar.src} alt="" className="absolute inset-0 size-full" style={lookImageStyle(look.picture)} />}
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-display text-[28px] font-semibold leading-[1.05]">{member.displayName}{showsAiTag(member) && <AiBadge />}</span>
                {roles && <span className="text-[13px] text-[#E2E8F0]">{roles}</span>}
                <span className="text-xs text-[#CBD5E1]">{meta}</span>
              </div>
            </div>
            <div className="flex items-end justify-end">
              {featured && <span className="rounded-full bg-[#EAB308] px-2.5 py-0.5 text-[11px] font-bold text-[#422006]">★ {featured}</span>}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            {base && member.handle && (
              <a href={memberCardUrl(base, member.handle)} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center rounded-lg bg-tungsten px-3.5 text-sm font-semibold text-ink hover:brightness-110">
                {t('BannerV2.openMemberCard')}<span className="sr-only"> {t('BannerV2.newTab')}</span>
              </a>
            )}
            <Dialog.Close className="min-h-10 rounded-lg border border-line bg-surface-2 px-3.5 text-sm font-semibold text-text hover:border-tungsten">{t('BannerV2.close')}</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
