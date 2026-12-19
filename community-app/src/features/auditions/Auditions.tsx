/**
 * ifc auditions on a casting call (Joey, Dec 13, 2026: "Community module"): the open-call date, the fair-play card, the
 * call rules and each role's tape length and sides; the poster's editor; and the review room's stars, notes and
 * callbacks. Each part shows only while its switch is on (Admin > Modules, under Casting calls).
 */
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  auditionProblems, blankFairPlay, FAIR_PLAY_COMP, getAudition, listReviews, myCallbacks, saveAudition, saveReview, TAPE_SECONDS,
  type AuditionDetails, type AuditionReview, type FairPlay, type FairPlayComp, type RoleExtras,
} from '@/core/auditions';
import type { CastingRole } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { shortDate } from '../collab/shared';

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const anyOn = (a: AuditionDetails | null | undefined) => Boolean(a && Object.values(a.switches).some(Boolean));

/** A call's audition details, read once per screen. */
export function useAudition(callId: string) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return useQuery({ queryKey: ['audition', callId, viewer.member?.id, version], queryFn: () => getAudition(viewer, callId), enabled: Boolean(callId) });
}

/** True while the call opens on a later day (Open-call dates on). */
export const notOpenYet = (a: AuditionDetails | null | undefined) => Boolean(a?.opensOn && a.opensOn > todayIso());

/** What every reader of the call sees, plus the poster's "Audition details" button. */
export function AuditionPanel({ callId, roles, canEdit }: { callId: string; roles: CastingRole[]; canEdit: boolean }) {
  const { t } = useT('auditions');
  const { data: a } = useAudition(callId);
  const [editing, setEditing] = useState(false);
  if (!a || !anyOn(a)) return null;
  const fp = a.fairPlay;
  const withExtras = roles.filter((r) => a.roles[r.id]?.sides || (a.takesTapes && a.roles[r.id]?.tapeSeconds));
  return (
    <section className="mt-5 flex flex-col gap-4" aria-label={t('Editor.title')}>
      {notOpenYet(a) && <p className="border border-tungsten/40 bg-tungsten-soft p-3 text-sm">{t('Details.opensOn', { date: shortDate(a.opensOn!) })}</p>}
      {fp && (
        <div className="border border-tungsten/60 p-4">
          <h2 className="font-display text-2xl">{t('Details.fairPlay')}</h2>
          <p className="mt-1 text-sm text-muted">{fp.abor ? t('Details.abor') : t('Details.noAbor')}</p>
          <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
            <dt className="text-muted">{t('Details.pay')}</dt><dd>{[...fp.comp.map((c) => t(`Comp.${c}`)), fp.rate].filter(Boolean).join(' · ')}</dd>
            {fp.workCopy && <><dt className="text-muted">{t('Details.workCopy')}</dt><dd>{fp.workCopy}</dd></>}
            {fp.credit && <><dt className="text-muted">{t('Details.credit')}</dt><dd>{fp.credit}</dd></>}
          </dl>
        </div>
      )}
      {a.rules && <div><h2 className="font-display text-2xl">{t('Details.rules')}</h2><p className="mt-1 whitespace-pre-line text-sm">{a.rules}</p></div>}
      {withExtras.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm">
          {withExtras.map((r) => (
            <li key={r.id}>
              <span className="font-medium">{r.name}</span>
              {a.takesTapes && a.roles[r.id]?.tapeSeconds ? <span className="text-muted"> · {t('Details.tapeLength', { seconds: a.roles[r.id]!.tapeSeconds })}</span> : null}
              {a.roles[r.id]?.sides ? (
                <details className="mt-1"><summary className="cursor-pointer text-tungsten">{t('Details.sides', { role: r.name })}</summary><p className="mt-1 whitespace-pre-line font-display text-base">{a.roles[r.id]!.sides}</p></details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit && <div><Button type="button" variant="secondary" onClick={() => setEditing(true)}>{t('Details.edit')}</Button></div>}
      {editing && <AuditionEditor callId={callId} roles={roles} details={a} onClose={() => setEditing(false)} />}
    </section>
  );
}

/** The poster's editor: only the parts whose switches are on. */
export function AuditionEditor({ callId, roles, details: a, onClose }: { callId: string; roles: CastingRole[]; details: AuditionDetails; onClose: () => void }) {
  const { t } = useT('auditions');
  const { viewer } = useViewer();
  const sw = a.switches;
  const ids = { opens: useId(), rules: useId() };
  const [opensOn, setOpensOn] = useState(a.opensOn ?? '');
  const [rules, setRules] = useState(a.rules ?? '');
  const [fair, setFair] = useState<FairPlay>(a.fairPlay ?? blankFairPlay());
  const [roleExtras, setRoleExtras] = useState<Record<string, RoleExtras>>(() => Object.fromEntries(roles.map((r) => [r.id, { ...a.roles[r.id] }])));
  const setRole = (id: string, patch: RoleExtras) => setRoleExtras((x) => ({ ...x, [id]: { ...x[id], ...patch } }));
  const toggle = (c: FairPlayComp) => setFair((f) => ({ ...f, comp: f.comp.includes(c) ? f.comp.filter((x) => x !== c) : [...f.comp, c] }));
  const input = {
    ...(sw.openWindow ? { opensOn: opensOn || null } : {}), ...(sw.rulesSides ? { rules } : {}), ...(sw.fairPlay ? { fairPlay: fair } : {}),
    ...(sw.selfTapes || sw.rulesSides ? { roles: roleExtras } : {}),
  };
  const save = useAdminMutation(() => {
    const e = auditionProblems(input, roles.map((r) => r.id), null);
    return e.length ? Promise.resolve({ ok: false as const, errors: e }) : saveAudition(viewer, callId, input);
  }, onClose);
  return (
    <AdminDialog title={t('Editor.title')} description={t('Editor.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        {sw.openWindow && <label htmlFor={ids.opens} className={labelClass}>{t('Editor.opensOn')}<input id={ids.opens} type="date" value={opensOn} onChange={(e) => setOpensOn(e.target.value)} className={inputClass} /></label>}
        {sw.rulesSides && (
          <label htmlFor={ids.rules} className={labelClass}>{t('Editor.rules')}
            <textarea id={ids.rules} rows={3} value={rules} maxLength={1500} onChange={(e) => setRules(e.target.value)} className={inputClass} />
            <span className="normal-case tracking-normal">{t('Editor.rulesHint')}</span>
          </label>
        )}
        {sw.fairPlay && (
          <fieldset className="flex flex-col gap-3 border border-line p-4">
            <legend className="px-1 text-sm font-medium">{t('Editor.fairPlay')}</legend>
            <p className="text-sm text-muted">{t('Editor.comp')}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {FAIR_PLAY_COMP.map((c) => <label key={c} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fair.comp.includes(c)} onChange={() => toggle(c)} />{t(`Comp.${c}`)}</label>)}
            </div>
            <label className={labelClass}>{t('Editor.rate')}<input value={fair.rate} maxLength={120} onChange={(e) => setFair({ ...fair, rate: e.target.value })} className={inputClass} /></label>
            <label className={labelClass}>{t('Editor.workCopy')}<input value={fair.workCopy} maxLength={120} onChange={(e) => setFair({ ...fair, workCopy: e.target.value })} className={inputClass} /></label>
            <label className={labelClass}>{t('Editor.credit')}<input value={fair.credit} maxLength={120} onChange={(e) => setFair({ ...fair, credit: e.target.value })} className={inputClass} /></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={fair.abor} onChange={(e) => setFair({ ...fair, abor: e.target.checked })} />{t('Editor.abor')}</label>
          </fieldset>
        )}
        {(sw.selfTapes || sw.rulesSides) && roles.map((r) => (
          <fieldset key={r.id} className="flex flex-col gap-3 border border-line p-4">
            <legend className="px-1 text-sm font-medium">{t('Editor.role', { role: r.name })}</legend>
            {sw.selfTapes && (
              <label className={labelClass}>{t('Editor.tapeSeconds')}
                <select value={roleExtras[r.id]?.tapeSeconds ?? 30} onChange={(e) => setRole(r.id, { tapeSeconds: Number(e.target.value) })} className={inputClass}>
                  {TAPE_SECONDS.map((n) => <option key={n} value={n}>{t('Editor.seconds', { n })}</option>)}
                </select>
              </label>
            )}
            {sw.rulesSides && <label className={labelClass}>{t('Editor.sides')}<textarea rows={4} maxLength={3000} value={roleExtras[r.id]?.sides ?? ''} onChange={(e) => setRole(r.id, { sides: e.target.value })} className={inputClass} /></label>}
          </fieldset>
        ))}
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending}>{t('Editor.save')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/** In the apply dialog: the tape length, and the confirmations the call asks for. */
export function TapeConfirmations({ a, roleId, value, onChange }: {
  a: AuditionDetails; roleId: string; value: { slated: boolean; adult: boolean; agreedRules: boolean }; onChange: (v: { slated: boolean; adult: boolean; agreedRules: boolean }) => void;
}) {
  const { t } = useT('auditions');
  const seconds = a.roles[roleId]?.tapeSeconds;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {a.takesTapes && seconds ? <p className="text-muted">{t('Apply.tapeLength', { seconds })}</p> : null}
      {a.takesTapes && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={value.slated} onChange={(e) => onChange({ ...value, slated: e.target.checked })} />{t('Apply.slated')}</label>}
      {a.takesTapes && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={value.adult} onChange={(e) => onChange({ ...value, adult: e.target.checked })} />{t('Apply.adult')}</label>}
      {a.rules ? (
        <div className="border border-line p-3">
          <p className="whitespace-pre-line">{a.rules}</p>
          <label className="mt-2 flex items-start gap-2"><input type="checkbox" className="mt-1" checked={value.agreedRules} onChange={(e) => onChange({ ...value, agreedRules: e.target.checked })} />{t('Apply.agree')}</label>
        </div>
      ) : null}
    </div>
  );
}

/** The review room's reviews for one call (empty unless the reader posted it and the switch is on). */
export function useReviews(callId: string, enabled: boolean) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return useQuery({ queryKey: ['audition-reviews', callId, viewer.member?.id, version], queryFn: () => listReviews(viewer, callId), enabled });
}

/** The poster's stars, private note and callback on one tape. */
export function ReviewControls({ applicationId, name, review }: { applicationId: string; name: string; review: AuditionReview | undefined }) {
  const { t } = useT('auditions');
  const { viewer } = useViewer();
  const [note, setNote] = useState(review?.note ?? '');
  const [when, setWhen] = useState(review?.callbackAt ?? '');
  const save = useAdminMutation((input: { stars?: number; note?: string; callbackAt?: string | null }) => saveReview(viewer, applicationId, input));
  const stars = review?.stars ?? 0;
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
      {review?.slated && <p className="text-xs text-muted">{t('Review.confirmed')}{review.agreedRules ? ` · ${t('Review.agreed')}` : ''}</p>}
      <div role="group" aria-label={`${t('Review.stars')}: ${name}`} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-pressed={n <= stars} aria-label={t('Review.star', { n })} onClick={() => save.run({ stars: stars === n ? 0 : n })}
            className={n <= stars ? 'min-h-11 min-w-11 text-2xl text-tungsten' : 'min-h-11 min-w-11 text-2xl text-line'}>★</button>
        ))}
      </div>
      <label className={labelClass}>{t('Review.note')}<textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} /></label>
      <div className="flex flex-wrap items-end gap-2">
        <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => save.run({ note })}>{t('Review.saveNote')}</Button>
        <label className={labelClass}>{t('Review.callback')}<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={inputClass} /></label>
        <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => save.run({ callbackAt: when || null })}>{t('Review.setCallback')}</Button>
        {review?.callbackAt && <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => { setWhen(''); save.run({ callbackAt: null }); }}>{t('Review.clearCallback')}</Button>}
      </div>
      {review?.callbackAt && <p className="text-sm text-tungsten">{t('Review.callbackSet', { when: fmtDateTime(review.callbackAt) })}</p>}
      <Errors errors={save.errors} />
    </div>
  );
}

/** An actor's own callback on one of their tapes (Review room on). */
export function MyCallbackNote({ applicationId }: { applicationId: string }) {
  const { t } = useT('auditions');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data = [] } = useQuery({ queryKey: ['my-callbacks', viewer.member?.id, version], queryFn: () => myCallbacks(viewer), enabled: Boolean(viewer.member) });
  const mine = data.find((c) => c.applicationId === applicationId);
  return mine ? <p className="mt-2 text-sm text-tungsten">{t('Mine.callback', { when: fmtDateTime(mine.callbackAt) })}</p> : null;
}
