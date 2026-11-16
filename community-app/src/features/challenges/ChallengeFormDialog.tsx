import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CHALLENGE_KINDS, saveChallenge, type Challenge, type ChallengeDraft, type ChallengeKind } from '@/core/challenges';
import { Button, ErrorList, fieldLabelClass, inputClass } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { useChallenges } from './ChallengeParts';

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
  const { viewer, refresh } = useChallenges();
  const navigate = useNavigate();
  const [d, setD] = useState<ChallengeDraft>(() => challenge ? { ...challenge } : {
    title: '', kind: 'monthly', summary: '', brief: '', rules: '', prize: '', kickoffLocation: 'Online', screeningLocation: 'Online', published: true, ...defaults('monthly'),
  });
  const [hasScreening, setHasScreening] = useState(challenge ? Boolean(challenge.screeningAt) : true);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const field = <K extends keyof ChallengeDraft>(k: K, v: ChallengeDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const dateField = (k: 'kickoffAt' | 'productionStartsAt' | 'productionEndsAt' | 'deadlineAt' | 'screeningAt', label: string) => (
    <label className={fieldLabelClass}>{label}
      <input type="datetime-local" value={local(d[k])} onChange={(e) => field(k, e.target.value ? new Date(e.target.value).toISOString() : '')} className={`${inputClass} mt-1 normal-case tracking-normal`} />
    </label>
  );
  const script = d.kind === 'script_to_screen';
  return (
    <AdminDialog title={challenge ? `Edit ${challenge.title}` : 'Create a challenge'} description="Publishing it puts the kickoff and the screening in Events, and they follow any change you make here." onClose={onClose}>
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
        <label className={fieldLabelClass}>Title<input value={d.title} maxLength={90} onChange={(e) => field('title', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>Kind
          <select value={d.kind} onChange={(e) => { const k = e.target.value as ChallengeKind; setD((x) => ({ ...x, kind: k, ...(challenge ? {} : defaults(k)) })); }} className={`${inputClass} mt-1 normal-case tracking-normal`}>
            {CHALLENGE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}: {k.blurb}</option>)}
          </select>
        </label>
        <label className={fieldLabelClass}>Summary (shows on the card)<textarea value={d.summary} rows={2} maxLength={300} onChange={(e) => field('summary', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{script ? 'The brief for writers' : 'The brief (the prompt)'}<textarea value={d.brief} rows={4} maxLength={6000} onChange={(e) => field('brief', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>Rules (start a line with “- ” for a list)<textarea value={d.rules} rows={3} maxLength={4000} onChange={(e) => field('rules', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>Prize (optional)<input value={d.prize} maxLength={500} onChange={(e) => field('prize', e.target.value)} placeholder={script ? 'The winning script gets produced by the Collective.' : ''} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          {dateField('kickoffAt', 'Kickoff')}
          <label className={fieldLabelClass}>Kickoff place<input value={d.kickoffLocation} maxLength={100} onChange={(e) => field('kickoffLocation', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          {dateField('productionStartsAt', script ? 'Writing starts' : 'Production starts')}
          {dateField('productionEndsAt', script ? 'Writing ends' : 'Production ends')}
          {dateField('deadlineAt', 'Submission deadline')}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hasScreening} onChange={(e) => setHasScreening(e.target.checked)} />{script ? 'Announce the winner at an event' : 'Hold a screening'}</label>
        {hasScreening && (
          <div className="grid gap-3 sm:grid-cols-2">
            {dateField('screeningAt', script ? 'Winner announcement' : 'Screening')}
            <label className={fieldLabelClass}>{script ? 'Announcement place' : 'Screening place'}<input value={d.screeningLocation} maxLength={100} onChange={(e) => field('screeningLocation', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          </div>
        )}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={d.published} onChange={(e) => field('published', e.target.checked)} className="mt-1" /><span>Published: members and visitors see it, and its events show in Events</span></label>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{challenge ? 'Save challenge' : 'Create challenge'}</Button></div>
      </form>
    </AdminDialog>
  );
}
