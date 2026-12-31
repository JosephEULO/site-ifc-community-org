import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import {
  confirmsDelete, deleteMember, hibernateMember, L4_REASONS, LEVELS, liftSuspension, REASONS, suspendMember, wakeHibernatedMember,
  type Level, type MemberStatus, type Reason,
} from '@/core/memberActions';
import type { Member } from '@/core/types';
import { Icon } from '@/design-system';
import { Errors, inputClass, labelClass } from '../AdminDialog';
import { ConfirmDialog } from '../invitations/ConfirmDialog';
import { useAdminMutation } from '../useAdminMutation';

const item = 'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm outline-none data-[highlighted]:bg-surface data-[highlighted]:text-tungsten data-[disabled]:opacity-50';
type Ask = 'hibernate' | 'wake' | 'suspend' | 'lift' | 'delete' | 'deleteSecond' | null;

/**
 * The ⋯ menu on a member's card in Admin › Members (switch member_actions; the Invitation card's menu pattern): Hibernate
 * or Wake, Suspend… or Lift suspension, then Delete member… in red below a line. Every action asks first; Delete asks
 * for the member's name (or DELETE) to be typed. Not shown on your own card.
 */
export function MemberActionsMenu({ member: m, status, onDone }: { member: Member; status: MemberStatus | undefined; onDone?: () => void }) {
  const { t } = useT('memberActions');
  const { viewer } = useViewer();
  const [ask, setAsk] = useState<Ask>(null);
  const [level, setLevel] = useState<Level>(2);
  const [reason, setReason] = useState<Reason>('kindness_code');
  const [note, setNote] = useState('');
  const [removedFor, setRemovedFor] = useState<Reason>('other');
  const [typed, setTyped] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const close = () => { setAsk(null); setTyped(''); setNote(''); setRemovedFor('other'); };
  const done = (message: string) => { close(); setNotice(message); onDone?.(); };
  const hibernate = useAdminMutation(() => hibernateMember(viewer, m.id), () => done(t('done.hibernated', { name: m.displayName })));
  const wake = useAdminMutation(() => wakeHibernatedMember(viewer, m.id), () => done(t('done.woken', { name: m.displayName })));
  const suspend = useAdminMutation(() => suspendMember(viewer, m.id, { level, reason, note }),
    (r) => done(r.status === 'pending_confirm' ? t('done.pendingConfirm', { name: m.displayName }) : t(`done.level${level}`, { name: m.displayName })));
  const lift = useAdminMutation(() => liftSuspension(viewer, m.id), () => done(t('done.lifted', { name: m.displayName })));
  const remove = useAdminMutation(() => deleteMember(viewer, m.id, typed, removedFor), () => done(t('done.deleted', { name: m.displayName })));
  if (viewer.member?.id === m.id) return null;
  const superAdmin = m.platformRole === 'super_admin';
  const reasons = level === 4 ? REASONS.filter((r) => L4_REASONS.includes(r)) : REASONS;
  const busy = hibernate.pending || wake.pending || suspend.pending || lift.pending || remove.pending;
  return (
    <>
      <Dropdown.Root modal={false}>
        <Dropdown.Trigger data-testid="member-actions-menu" className="grid size-11 shrink-0 place-items-center rounded-full text-text outline-none hover:text-tungsten focus-visible:ring-2 focus-visible:ring-tungsten" aria-label={t('menu.more', { name: m.displayName })}>
          <Icon name="more" />
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content align="end" sideOffset={6} className="z-[70] w-60 rounded-xl border border-line bg-surface-2 p-1.5 shadow-2xl shadow-black/60">
            {status?.state === 'hibernated'
              ? <Dropdown.Item className={item} onSelect={() => setAsk('wake')}>{t('menu.wake')}</Dropdown.Item>
              : <Dropdown.Item className={item} disabled={Boolean(status) || superAdmin} onSelect={() => setAsk('hibernate')}>{t('menu.hibernate')}</Dropdown.Item>}
            {status?.state === 'suspended'
              ? <Dropdown.Item className={item} onSelect={() => setAsk('lift')}>{t('menu.lift')}</Dropdown.Item>
              : <Dropdown.Item className={item} disabled={status?.state === 'hibernated'} onSelect={() => setAsk('suspend')}>{t('menu.suspend')}</Dropdown.Item>}
            <Dropdown.Separator className="my-1 h-px bg-line" />
            <Dropdown.Item className={`${item} text-danger data-[highlighted]:text-danger`} disabled={superAdmin} onSelect={() => setAsk('delete')}>{t('menu.delete')}</Dropdown.Item>
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
      {notice && <p role="status" className="text-[11px] text-muted">{notice}</p>}
      {ask === 'hibernate' && (
        <ConfirmDialog title={t('hibernate.title', { name: m.displayName })} description={t('hibernate.body')} confirm={t('hibernate.yes')} cancel={t('cancel')} busy={busy}
          onClose={close} onConfirm={() => hibernate.run(undefined)}><div className="mt-3"><Errors errors={hibernate.errors} /></div></ConfirmDialog>
      )}
      {ask === 'wake' && (
        <ConfirmDialog title={t('wake.title', { name: m.displayName })} description={t('wake.body')} confirm={t('wake.yes')} cancel={t('cancel')} busy={busy}
          onClose={close} onConfirm={() => wake.run(undefined)}><div className="mt-3"><Errors errors={wake.errors} /></div></ConfirmDialog>
      )}
      {ask === 'lift' && (
        <ConfirmDialog title={t('lift.title', { name: m.displayName })} description={t('lift.body')} confirm={t('lift.yes')} cancel={t('cancel')} busy={busy}
          onClose={close} onConfirm={() => lift.run(undefined)}><div className="mt-3"><Errors errors={lift.errors} /></div></ConfirmDialog>
      )}
      {ask === 'suspend' && (
        <ConfirmDialog title={t('suspend.title', { name: m.displayName })} description={superAdmin ? t('suspend.secondAdmin') : t('suspend.body')} confirm={t(`suspend.yes${level}`)} cancel={t('cancel')}
          danger={level >= 3} busy={busy} onClose={close} onConfirm={() => suspend.run(undefined)}>
          <fieldset className="mt-4 flex flex-col gap-2">
            <legend className={labelClass}>{t('suspend.level')}</legend>
            {LEVELS.map((l) => (
              <label key={l} className="flex items-start gap-2 text-sm">
                <input type="radio" name="level" className="mt-1 size-4 accent-[var(--color-tungsten)]" checked={level === l}
                  onChange={() => { setLevel(l); if (l === 4 && !L4_REASONS.includes(reason)) setReason('threats'); }} />
                <span><strong>{t(`levels.${l}.name`)}</strong> <span className="text-muted">{t(`levels.${l}.short`)}</span></span>
              </label>
            ))}
          </fieldset>
          <label className={`${labelClass} mt-3`}>{t('suspend.reason')}
            <select className={inputClass} value={reason} onChange={(e) => setReason(e.target.value as Reason)}>
              {reasons.map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}
            </select>
          </label>
          <label className={`${labelClass} mt-3`}>{reason === 'other' ? t('suspend.noteRequired') : t('suspend.note')}
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </label>
          <div className="mt-3"><Errors errors={suspend.errors} /></div>
        </ConfirmDialog>
      )}
      {ask === 'delete' && (
        <ConfirmDialog title={t('delete.title', { name: m.displayName })} description={t('delete.body')} confirm={t('delete.next')} cancel={t('cancel')} danger
          onClose={close} onConfirm={() => setAsk('deleteSecond')}>
          <ul className="mt-3 list-disc pl-5 text-sm text-muted">
            <li>{t('delete.goes')}</li>
            <li>{t('delete.credits')}</li>
            <li>{t('delete.kept')}</li>
          </ul>
        </ConfirmDialog>
      )}
      {ask === 'deleteSecond' && (
        <ConfirmDialog title={t('delete.confirmTitle')} description={t('delete.typeIt', { name: m.displayName })} confirm={t('delete.yes')} cancel={t('cancel')} danger
          busy={busy || !confirmsDelete(typed, m.displayName)} onClose={close} onConfirm={() => remove.run(undefined)}>
          <label className={`${labelClass} mt-4`}>{t('delete.typeLabel')}
            <input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-testid="delete-confirm-input" />
          </label>
          <label className={`${labelClass} mt-3`}>{t('suspend.reason')}
            <select className={inputClass} value={removedFor} onChange={(e) => setRemovedFor(e.target.value as Reason)} data-testid="delete-reason">
              {REASONS.map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}
            </select>
          </label>
          <div className="mt-3"><Errors errors={remove.errors} /></div>
        </ConfirmDialog>
      )}
    </>
  );
}

/** The status pill a hibernated or suspended member's card shows. */
export function MemberStatusPill({ status }: { status: MemberStatus | undefined }) {
  const { t } = useT('memberActions');
  if (!status) return null;
  const label = status.state === 'hibernated' ? t('status.hibernated') : t('status.suspended', { level: status.level ?? 3 });
  return <span data-testid="member-status" className="rounded-full border border-danger/60 px-2 py-0.5 text-[11px] font-medium text-danger">{label}</span>;
}
