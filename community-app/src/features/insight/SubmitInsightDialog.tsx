/** Sharing a Rough Cut with Insight: the film, the version, the window, and what viewers are asked about. */
import { useState } from 'react';
import { AUDIENCE_LABELS, FILM_FORMATS, FILM_STAGES, submitInsightFilm, type FilmAudience, type NewInsightFilm } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { CategoryPicker } from './CategoryPicker';

const legend = 'px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
/** A date input's value ("2026-11-20") as the start of that day in the member's own time zone. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : null);

export function SubmitInsightDialog({ onClose, onShared }: { onClose: () => void; onShared?: (id: string) => void }) {
  const { viewer } = useViewer();
  const [input, setInput] = useState<NewInsightFilm>({
    title: '', logline: '', videoUrl: '', runtimeMinutes: null, credits: '', audience: 'members', consentRights: false, consentPeople: false,
    genre: '', format: 'Short', stage: 'Rough cut', director: viewer.member?.displayName ?? '', statement: '', versionLabel: 'V1', opensAt: null, closesAt: null,
    categories: [{ key: 'story', rating: false }, { key: 'pacing', rating: true }, { key: 'performances', rating: false }], questions: [],
  });
  const [opens, setOpens] = useState('');
  const [closes, setCloses] = useState('');
  const set = <K extends keyof NewInsightFilm>(k: K, v: NewInsightFilm[K]) => setInput((i) => ({ ...i, [k]: v }));
  const send = useAdminMutation(() => submitInsightFilm(viewer, { ...input, opensAt: dayStart(opens), closesAt: dayStart(closes) }), (id) => { onShared?.(id); onClose(); });
  return (
    <AdminDialog title="Share a rough cut" description="Viewers leave private notes at moments in your film. Each viewer sees only their own notes; you see them all. Your cut shows from YouTube or Vimeo (unlisted links work); nothing is uploaded here." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Synopsis<textarea value={input.logline} rows={2} maxLength={300} onChange={(e) => set('logline', e.target.value)} className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Genre<input value={input.genre} maxLength={40} onChange={(e) => set('genre', e.target.value)} className={inputClass} placeholder="Thriller" /></label>
          <label className={labelClass}>Director<input value={input.director} maxLength={100} onChange={(e) => set('director', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Format<select value={input.format} onChange={(e) => set('format', e.target.value)} className={inputClass}>{FILM_FORMATS.map((f) => <option key={f}>{f}</option>)}</select></label>
          <label className={labelClass}>Stage<select value={input.stage} onChange={(e) => set('stage', e.target.value)} className={inputClass}>{FILM_STAGES.map((s) => <option key={s}>{s}</option>)}</select></label>
        </div>
        <fieldset className="grid gap-3 border border-line p-3 sm:grid-cols-3">
          <legend className={legend}>This cut</legend>
          <label className={`${labelClass} sm:col-span-3`}>YouTube or Vimeo link<input type="url" value={input.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} className={inputClass} placeholder="https://vimeo.com/…" /></label>
          <label className={labelClass}>Version<input value={input.versionLabel} maxLength={30} onChange={(e) => set('versionLabel', e.target.value)} className={inputClass} placeholder="V1" /></label>
          <label className={labelClass}>Runtime (minutes)<input type="number" min={1} max={300} value={input.runtimeMinutes ?? ''} onChange={(e) => set('runtimeMinutes', e.target.value ? Number(e.target.value) : null)} className={inputClass} /></label>
          <label className={labelClass}>Who can watch<select value={input.audience} onChange={(e) => set('audience', e.target.value as FilmAudience)} className={inputClass}>{(Object.keys(AUDIENCE_LABELS) as FilmAudience[]).map((a) => <option key={a} value={a}>{AUDIENCE_LABELS[a]}</option>)}</select></label>
        </fieldset>
        <fieldset className="grid gap-3 border border-line p-3 sm:grid-cols-2">
          <legend className={legend}>When feedback is open</legend>
          <label className={labelClass}>Opens (optional)<input type="date" value={opens} onChange={(e) => setOpens(e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Closes (optional)<input type="date" value={closes} onChange={(e) => setCloses(e.target.value)} className={inputClass} /></label>
          <p className="text-xs text-muted sm:col-span-2">Leave both empty to open feedback now, with no end date. Viewers can change their notes until it closes.</p>
        </fieldset>
        <CategoryPicker categories={input.categories} onCategories={(c) => set('categories', c)} questions={input.questions} onQuestions={(q) => set('questions', q)} />
        <label className={labelClass}>A note from you to viewers (optional)<textarea value={input.statement} rows={3} maxLength={1500} onChange={(e) => set('statement', e.target.value)} className={inputClass} placeholder="What you're unsure about, what you've changed since the last cut" /></label>
        <label className={labelClass}>Credits (optional)<textarea value={input.credits} rows={2} maxLength={1500} onChange={(e) => set('credits', e.target.value)} className={inputClass} /></label>
        <fieldset className="flex flex-col gap-2 border border-line p-3 text-sm">
          <legend className={legend}>Before you share</legend>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentRights} onChange={(e) => set('consentRights', e.target.checked)} />I made this film or have the rights to share it, including its music.</label>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={input.consentPeople} onChange={(e) => set('consentPeople', e.target.checked)} />Everyone on screen agreed to be shown to community members.</label>
        </fieldset>
        <Errors errors={send.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={send.pending}>Share rough cut</Button></div>
      </form>
    </AdminDialog>
  );
}
