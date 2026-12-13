/**
 * "Member since" for the banner v2 (migration 0042; owner-approved Dec 13, 2026). The Super Admin alone sets the year a
 * member's banner says they've been a member since, for any member, or clears it so the join year shows again. Members
 * can't change their own; the data service refuses them (403) and audits each change with the Super Admin as the actor.
 * The same form sits in the member's profile editor and in the banner's ⋯ menu (as a dialog).
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useId, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { MEMBER_SINCE_MIN, setMemberSince, validMemberSinceYear } from '@/core/profileBanner';
import type { Member } from '@/core/types';
import { useAfterWrite } from '@/core/useAfterWrite';

export function MemberSinceForm({ member, current, onSaved }: {
  member: Member;
  /** The year saved now, if any (else the banner shows the join year). */
  current?: number;
  onSaved?: (year: number | null) => void;
}) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const afterWrite = useAfterWrite();
  const id = useId();
  const max = new Date().getFullYear();
  const [value, setValue] = useState(current ? String(current) : '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState('');

  async function save(year: number | null) {
    if (year !== null && !validMemberSinceYear(year)) { setErrors([t('BannerV2.memberSince.range', { min: MEMBER_SINCE_MIN, max })]); return; }
    setBusy(true); setErrors([]); setDone('');
    const r = await setMemberSince(viewer, member.id, year);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    setDone(year === null ? t('BannerV2.memberSince.cleared', { year: member.joinedYear }) : t('BannerV2.memberSince.saved', { year }));
    if (year === null) setValue('');
    await afterWrite();
    onSaved?.(year);
  }

  return (
    <form className="flex flex-col gap-3" noValidate onSubmit={(e) => { e.preventDefault(); void save(value.trim() ? Number(value) : null); }}>
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">{t('BannerV2.memberSince.label')}</label>
        <input id={id} type="number" inputMode="numeric" min={MEMBER_SINCE_MIN} max={max} step={1} value={value}
          placeholder={String(member.joinedYear || '')} onChange={(e) => setValue(e.target.value)}
          className="min-h-11 w-36 rounded-lg border border-line bg-surface-2 px-3 text-text focus-visible:border-tungsten focus-visible:outline-none" />
        <p className="text-xs text-muted">{t('BannerV2.memberSince.hint', { min: MEMBER_SINCE_MIN, max, year: member.joinedYear })}</p>
      </div>
      {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {done && <p role="status" className="text-sm text-tungsten">{done}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-tungsten px-4 text-sm font-bold text-ink hover:brightness-110 disabled:opacity-60">{t('BannerV2.memberSince.save')}</button>
        <button type="button" disabled={busy || current === undefined} onClick={() => void save(null)}
          className="min-h-11 rounded-lg border border-line bg-surface-2 px-4 text-sm font-semibold text-text hover:border-tungsten disabled:opacity-50">{t('BannerV2.memberSince.useJoinYear')}</button>
      </div>
    </form>
  );
}

/** The editor section: shown to the Super Admin only. */
export function MemberSinceSection({ member }: { member: Member }) {
  const { t } = useT('profiles');
  return (
    <section aria-labelledby="member-since-h" className="flex flex-col gap-4 border border-line p-5">
      <div>
        <h2 id="member-since-h" className="font-display text-3xl">{t('BannerV2.memberSince.heading')} <span className="label-caps align-middle text-tungsten">{t('SignInSection.superAdminOnly')}</span></h2>
        <p className="mt-1 text-sm text-muted">{t('BannerV2.memberSince.intro', { name: member.displayName })}</p>
      </div>
      <MemberSinceForm member={member} current={member.memberSinceYear} />
    </section>
  );
}

/** The same form in a dialog, from the banner's ⋯ menu (Super Admin). */
export function MemberSinceDialog({ member, current, onClose }: { member: Member; current?: number; onClose: () => void }) {
  const { t } = useT('profiles');
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col gap-3 overflow-y-auto border-t border-line bg-surface p-5 text-text shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,24rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[14px] sm:border">
          <Dialog.Title className="text-[17px] font-bold">{t('BannerV2.memberSince.heading')}</Dialog.Title>
          <Dialog.Description className="text-sm text-muted">{t('BannerV2.memberSince.intro', { name: member.displayName })}</Dialog.Description>
          <MemberSinceForm member={member} current={current} />
          <Dialog.Close className="min-h-11 self-end rounded-lg px-3 text-sm text-muted hover:text-text">{t('BannerV2.close')}</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
