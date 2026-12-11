import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CHALLENGE_KINDS, saveChallenge, type Challenge, type ChallengeDraft, type ChallengeKind } from '@/core/challenges';
import { Button, ErrorList, fieldLabelClass, inputClass } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { useT } from '@/core/i18n';
import { getSpaces, spaceModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { kindLabel, useChallenges } from './ChallengeParts';

const DAY = 86_400_000;
/** "2026-11-20T19:00" in the viewer's time zone, for datetime-local fields. */
const local = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const at = (days: number, hour: number) => { const d = new Date(Date.now() + days * DAY); d.setHours(hour, 0, 0, 0); return d.toISOString(); };

/** Sensible dates for each kind, so a new challenge starts filled in. */
function defaults(kind: ChallengeKind): Pick<ChallengeDraft, 'kickoffAt' | 'productionStartsAt' | 'productionEndsAt' | 'deadlineAt' | 'screeningAt'> {
  const span = kind === 'weekly' ? 7 : kind === 'monthly' ? 30 : kind === 'festival' ? 60 : 120;
  return { kickoffAt: at(3, 19), productionStartsAt: at(3, 19), productionEndsAt: at(3 + span, 21), deadlineAt: at(3 + span, 23), screeningAt: at(3 + span + 7, 19) };
}

export function ChallengeFormDialog({ challenge, onClose }: { challenge?: Challenge; onClose: () => void }) {
  const { t } = useT('challenges');
  const { viewer, refresh } = useChallenges();
  const navigate = useNavigate();
  const [d, setD] = useState<ChallengeDraft>(() => challenge ? { ...challenge } : {
    title: '', kind: 'monthly', summary: '', brief: '', rules: '', prize: '', kickoffLocation: 'Online', screeningLocation: 'Online', published: true, ...defaults('monthly'),
  });
  const [hasScreening, setHasScreening] = useState(challenge ? Boolean(challenge.screeningAt) : true);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const field = <K extends keyof ChallengeDraft>(k: K, v: ChallengeDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  // Room features: a challenge can belong to a Room whose Challenges tab is on. The picker hides while no Room has one.
  const { account } = useViewer();
  const { data: spaces } = useQuery({ queryKey: ['spaces', 'challenge-rooms', account.id], queryFn: () => getSpaces(viewer) });
  const rooms = (spaces ?? []).filter((s) => s.id !== 'lab' && (spaceModuleOn(s, 'challenges') || s.id === challenge?.spaceId));
  const dateField = (k: 'kickoffAt' | 'productionStartsAt' | 'productionEndsAt' | 'deadlineAt' | 'screeningAt', label: string) => (
    <label className={fieldLabelClass}>{label}
      <input type="datetime-local" value={local(d[k])} onChange={(e) => field(k, e.target.value ? new Date(e.target.value).toISOString() : '')} className={`${inputClass} mt-1 normal-case tracking-normal`} />
    </label>
  );
  const script = d.kind === 'script_to_screen';
  return (
    <AdminDialog title={challenge ? t('ChallengeFormDialog.editTitle', { title: challenge.title }) : t('ChallengesPage.create')} description={t('ChallengeFormDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await saveChallenge(viewer, challenge?.id ?? null, { ...d, screeningAt: hasScreening ? d.screeningAt : null });
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        void refresh(); onClose();
        if (!challenge || challenge.slug !== r.value) void navigate(`/challenges/${r.value}`);
      }}>
        <ErrorList errors={errors} />
        <label className={fieldLabelClass}>{t('ChallengeFormDialog.title')}<input value={d.title} maxLength={90} onChange={(e) => field('title', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{t('ChallengeFormDialog.kind')}
          <select value={d.kind} onChange={(e) => { const k = e.target.value as ChallengeKind; setD((x) => ({ ...x, kind: k, ...(challenge ? {} : defaults(k)) })); }} className={`${inputClass} mt-1 normal-case tracking-normal`}>
            {CHALLENGE_KINDS.map((k) => <option key={k.id} value={k.id}>{t('ChallengeFormDialog.kindOption', { label: kindLabel(k.id), blurb: kindLabel(k.id, 'blurb') })}</option>)}
          </select>
        </label>
        <label className={fieldLabelClass}>{t('ChallengeFormDialog.summary')}<textarea value={d.summary} rows={2} maxLength={300} onChange={(e) => field('summary', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{script ? t('ChallengeFormDialog.briefWriters') : t('ChallengeFormDialog.brief')}<textarea value={d.brief} rows={4} maxLength={6000} onChange={(e) => field('brief', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{t('ChallengeFormDialog.rules')}<textarea value={d.rules} rows={3} maxLength={4000} onChange={(e) => field('rules', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{t('ChallengeFormDialog.prize')}<input value={d.prize} maxLength={500} onChange={(e) => field('prize', e.target.value)} placeholder={script ? t('ChallengeFormDialog.prizePlaceholder') : ''} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          {dateField('kickoffAt', t('Calendar.kickoff'))}
          <label className={fieldLabelClass}>{t('ChallengeFormDialog.kickoffPlace')}<input value={d.kickoffLocation} maxLength={100} onChange={(e) => field('kickoffLocation', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          {dateField('productionStartsAt', script ? t('ChallengeFormDialog.writingStarts') : t('ChallengeFormDialog.productionStarts'))}
          {dateField('productionEndsAt', script ? t('ChallengeFormDialog.writingEnds') : t('ChallengeFormDialog.productionEnds'))}
          {dateField('deadlineAt', t('Calendar.deadline'))}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hasScreening} onChange={(e) => setHasScreening(e.target.checked)} />{script ? t('ChallengeFormDialog.announceAtEvent') : t('ChallengeFormDialog.holdScreening')}</label>
        {hasScreening && (
          <div className="grid gap-3 sm:grid-cols-2">
            {dateField('screeningAt', script ? t('ChallengeFormDialog.winnerAnnouncement') : t('Calendar.screening'))}
            <label className={fieldLabelClass}>{script ? t('ChallengeFormDialog.announcementPlace') : t('ChallengeFormDialog.screeningPlace')}<input value={d.screeningLocation} maxLength={100} onChange={(e) => field('screeningLocation', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          </div>
        )}
        {rooms.length > 0 && (
          <label className={fieldLabelClass}>{t('ChallengeFormDialog.room')}
            <select value={d.spaceId ?? ''} onChange={(e) => field('spaceId', e.target.value || null)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
              <option value="">{t('ChallengeFormDialog.wholeCommunity')}</option>
              {rooms.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={d.published} onChange={(e) => field('published', e.target.checked)} className="mt-1" /><span>{t('ChallengeFormDialog.published')}</span></label>
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={busy}>{challenge ? t('ChallengeFormDialog.save') : t('ChallengeFormDialog.createButton')}</Button></div>
      </form>
    </AdminDialog>
  );
}
