/** Pieces both Resource booking pages use: the sign-in prompt, the no-payments note, the form, a card and a time range. */
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, fmtDateTime, moduleNamespace, useT } from '@/core/public';
import { KINDS, type Resource, type ResourceDraft, type Result, type Slot } from '../client/api';

export const NS = moduleNamespace('resource_booking');
export const tap = 'min-h-11';
export const field = 'w-full border border-line bg-surface-2 p-2 text-sm';

/** A booking's start and end, in the member's own time zone. */
export function When({ slot }: { slot: Slot }) {
  const { t } = useT(NS);
  const from = fmtDateTime(slot.starts_at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const sameDay = new Date(slot.starts_at).toDateString() === new Date(slot.ends_at).toDateString();
  const to = fmtDateTime(slot.ends_at, sameDay ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <span>{t('when', { from, to })}</span>;
}

export function SignInPrompt() {
  const { t } = useT(NS);
  return <EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState>;
}

export function NoPayments() {
  const { t } = useT(NS);
  return <p className="mb-4 border-l-2 border-tungsten pl-3 text-sm">{t('noPayments')}</p>;
}

export const EMPTY_DRAFT: ResourceDraft = { name: '', kind: '', area: '', capacity: null, description: '', house_rules: '', usually_available: '', min_notice_hours: 24, max_hours: 8 };
export const draftOf = (r: Resource): ResourceDraft => ({
  name: r.name, kind: r.kind, area: r.area, capacity: r.capacity, description: r.description, house_rules: r.house_rules,
  usually_available: r.usually_available, min_notice_hours: r.min_notice_hours, max_hours: r.max_hours,
});

export function ResourceForm({ initial, onSave, onCancel, submitLabel }: {
  initial: ResourceDraft; onSave: (d: ResourceDraft) => Promise<Result<Resource>>; onCancel: () => void; submitLabel: string;
}) {
  const { t } = useT(NS);
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const num = (v: string) => (v === '' ? null : Number(v));
  return (
    <Card className="p-4 sm:p-5">
      <form className="space-y-4" aria-label={submitLabel} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        const r = await onSave(d);
        setBusy(false);
        if (!r.ok) setError(r.message);
      }}>
        <div><label htmlFor={`${id}-n`} className="block text-sm">{t('form.name')}</label>
          <input id={`${id}-n`} required minLength={3} maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={`${field} ${tap}`} /></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label htmlFor={`${id}-k`} className="block text-sm">{t('form.kind')}</label>
            <select id={`${id}-k`} required value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as ResourceDraft['kind'] })} className={`${field} ${tap}`}>
              <option value="">{t('form.pick')}</option>
              {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
            </select></div>
          <div><label htmlFor={`${id}-a`} className="block text-sm">{t('form.area')}</label>
            <input id={`${id}-a`} required minLength={2} maxLength={80} value={d.area} onChange={(e) => setD({ ...d, area: e.target.value })} className={`${field} ${tap}`} /></div>
          <div><label htmlFor={`${id}-c`} className="block text-sm">{t('form.capacity')}</label>
            <input id={`${id}-c`} type="number" min={1} max={500} value={d.capacity ?? ''} onChange={(e) => setD({ ...d, capacity: num(e.target.value) })} className={`${field} ${tap}`} /></div>
        </div>
        <div><label htmlFor={`${id}-d`} className="block text-sm">{t('form.description')}</label>
          <textarea id={`${id}-d`} maxLength={1500} rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} className={field} /></div>
        <div><label htmlFor={`${id}-r`} className="block text-sm">{t('form.houseRules')}</label>
          <textarea id={`${id}-r`} maxLength={1000} rows={2} value={d.house_rules} onChange={(e) => setD({ ...d, house_rules: e.target.value })} className={field} /></div>
        <div><label htmlFor={`${id}-u`} className="block text-sm">{t('form.usually')}</label>
          <input id={`${id}-u`} maxLength={300} value={d.usually_available} placeholder={t('form.usuallyHint')} onChange={(e) => setD({ ...d, usually_available: e.target.value })} className={`${field} ${tap}`} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor={`${id}-m`} className="block text-sm">{t('form.notice')}</label>
            <input id={`${id}-m`} type="number" required min={0} max={336} value={d.min_notice_hours} onChange={(e) => setD({ ...d, min_notice_hours: Number(e.target.value) })} className={`${field} ${tap}`} /></div>
          <div><label htmlFor={`${id}-x`} className="block text-sm">{t('form.maxHours')}</label>
            <input id={`${id}-x`} type="number" required min={1} max={72} value={d.max_hours} onChange={(e) => setD({ ...d, max_hours: Number(e.target.value) })} className={`${field} ${tap}`} /></div>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className={tap} disabled={busy}>{submitLabel}</Button>
          <Button type="button" variant="secondary" className={tap} onClick={onCancel}>{t('form.cancel')}</Button>
        </div>
      </form>
    </Card>
  );
}

export function ResourceCard({ resource }: { resource: Resource }) {
  const { t } = useT(NS);
  return (
    <Card as="article" className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl"><Link to={`/bookings/${resource.id}`} className="hover:underline">{resource.name}</Link></h2>
          <p className="text-sm text-muted"><Icon name="events" className="mr-1 inline size-4" />{t(`kind.${resource.kind}`)} · {resource.area}
            {resource.capacity ? ` · ${t('fits', { count: resource.capacity })}` : ''}</p>
        </div>
        {resource.status !== 'active' && <span className="label-caps text-xs text-muted">{t(`status.${resource.status}`)}</span>}
      </div>
      {resource.usually_available && <p className="mt-2 text-sm">{t('usually', { when: resource.usually_available })}</p>}
      <p className="mt-3 text-xs text-muted">{t('sharedBy', { name: resource.owner.display_name })}</p>
    </Card>
  );
}
