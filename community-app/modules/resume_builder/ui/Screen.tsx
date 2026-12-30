/**
 * Profile › Résumé (resume_builder): the member picks a layout, what to show and the contact details to print, and sees
 * the one-page résumé the data service builds from their profile. Print or Save as PDF prints that page (US Letter or A4);
 * a share link can be turned on and off. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, isSignedIn, moduleNamespace, useLevel, useT, useViewer, type LevelRule } from '@/core/public';
import { resumeApi, type Layout, type Mine, type Paper, type ResumeApi, type Settings, type Training } from '../client/api';

const NS = moduleNamespace('resume_builder');
const tap = 'min-h-11';
const field = 'min-h-11 w-full border border-line bg-surface px-3 text-sm text-text';
const MINE: LevelRule = { kind: 'pick', tiers: ['talent', 'filmmaker', 'studio'], below: 'view' };
const DEFAULTS: Record<Layout, string[]> = {
  actor: ['acting-credits', 'training', 'special-skills'],
  crew: ['production-credits', 'filmography', 'training', 'skills', 'equipment'],
};

export default function Screen({ api = resumeApi }: { api?: ResumeApi }) {
  const { t, i18n } = useT(NS);
  const lang = (i18n?.language ?? 'en').slice(0, 2);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const full = useLevel(MINE) === 'full';
  const [mine, setMine] = useState<Mine | null | undefined>(undefined);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const load = useCallback(async () => {
    const m = full ? await api.mine('letter', lang) : null;
    setMine(m);
    if (m) setDraft(m.settings);
  }, [api, full, lang]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  if (!signedIn) {
    return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  if (!full) return <>{header}<p className="text-sm text-muted">{t('lookOnly')}</p></>;
  if (mine === undefined) return <>{header}<Skeleton className="h-96" /></>;
  if (mine === null || !draft) {
    return <>{header}<EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setMine(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState></>;
  }
  const save = async (next: Settings) => {
    setSaved(false);
    const r = await api.save(next, lang);
    if (r.ok) { setMine(r.mine); setDraft(r.mine.settings); setErrors([]); setSaved(true); } else setErrors(r.errors);
  };
  return (
    <>
      {header}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="min-w-0 space-y-4">
          <Choices draft={draft} sections={mine.sections} onChange={setDraft} onSave={() => void save(draft)} />
          {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {saved && <p role="status" className="text-sm text-muted">{t('saved')}</p>}
          <ShareLink url={mine.share_url} api={api} onChanged={(url) => setMine({ ...mine, share_url: url })} />
          <p className="text-xs text-muted">{t('fromProfile')} <Link to="/me/edit" className="underline">{t('editProfile')}</Link></p>
        </div>
        <Preview html={mine.html} />
      </div>
    </>
  );
}

function Choices({ draft, sections, onChange, onSave }: { draft: Settings; sections: string[]; onChange: (s: Settings) => void; onSave: () => void }) {
  const { t } = useT(NS);
  const id = useId();
  const set = (patch: Partial<Settings>) => onChange({ ...draft, ...patch });
  const setTraining = (i: number, patch: Partial<Training>) => set({ training: draft.training.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  return (
    <Card className="p-4">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
        <fieldset>
          <legend className="text-sm font-medium">{t('layout.title')}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(['actor', 'crew'] as const).map((l) => (
              <label key={l} className={`${tap} inline-flex items-center gap-2 border px-3 text-sm ${draft.layout === l ? 'border-tungsten text-tungsten' : 'border-line'}`}>
                <input type="radio" name={`${id}-layout`} checked={draft.layout === l} onChange={() => set({ layout: l, sections: DEFAULTS[l] })} />{t(`layout.${l}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium">{t('show.title')}</legend>
          <div className="mt-1 grid gap-1 sm:grid-cols-2">
            {sections.map((s) => (
              <label key={s} className={`${tap} inline-flex items-center gap-2 text-sm`}>
                <input type="checkbox" checked={draft.sections.includes(s)} onChange={(e) => set({ sections: e.target.checked ? [...draft.sections, s] : draft.sections.filter((x) => x !== s) })} />
                {t(`section.${s}`)}
              </label>
            ))}
            <label className={`${tap} inline-flex items-center gap-2 text-sm`}>
              <input type="checkbox" checked={draft.show_headshot} onChange={(e) => set({ show_headshot: e.target.checked })} />{t('show.headshot')}
            </label>
            <label className={`${tap} inline-flex items-center gap-2 text-sm`}>
              <input type="checkbox" checked={draft.show_location} onChange={(e) => set({ show_location: e.target.checked })} />{t('show.location')}
            </label>
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('contact.title')}</legend>
          <p className="text-xs text-muted">{t('contact.note')}</p>
          <label className="block text-sm" htmlFor={`${id}-email`}>{t('contact.email')}
            <input id={`${id}-email`} type="email" maxLength={120} value={draft.contact_email} onChange={(e) => set({ contact_email: e.target.value })} className={field} />
          </label>
          <label className="block text-sm" htmlFor={`${id}-phone`}>{t('contact.phone')}
            <input id={`${id}-phone`} type="tel" maxLength={40} value={draft.contact_phone} onChange={(e) => set({ contact_phone: e.target.value })} className={field} />
          </label>
          <label className="block text-sm" htmlFor={`${id}-web`}>{t('contact.website')}
            <input id={`${id}-web`} type="url" maxLength={300} value={draft.website} onChange={(e) => set({ website: e.target.value })} className={field} />
          </label>
        </fieldset>
        {draft.sections.includes('training') && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('training.title')}</legend>
            {draft.training.map((x, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end">
                <label className="text-sm" htmlFor={`${id}-t${i}-what`}>{t('training.what')}
                  <input id={`${id}-t${i}-what`} maxLength={120} value={x.what} onChange={(e) => setTraining(i, { what: e.target.value })} className={field} />
                </label>
                <label className="text-sm" htmlFor={`${id}-t${i}-where`}>{t('training.where')}
                  <input id={`${id}-t${i}-where`} maxLength={120} value={x.where} onChange={(e) => setTraining(i, { where: e.target.value })} className={field} />
                </label>
                <label className="text-sm" htmlFor={`${id}-t${i}-year`}>{t('training.year')}
                  <input id={`${id}-t${i}-year`} maxLength={20} value={x.year} onChange={(e) => setTraining(i, { year: e.target.value })} className={field} />
                </label>
                <Button type="button" variant="secondary" className={tap} onClick={() => set({ training: draft.training.filter((_, k) => k !== i) })}>{t('training.remove')}</Button>
              </div>
            ))}
            {draft.training.length < 15 && <Button type="button" variant="secondary" className={tap} onClick={() => set({ training: [...draft.training, { what: '', where: '', year: '' }] })}>{t('training.add')}</Button>}
          </fieldset>
        )}
        <fieldset>
          <legend className="text-sm font-medium">{t('paper.title')}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {(['letter', 'a4'] as const satisfies readonly Paper[]).map((p) => (
              <label key={p} className={`${tap} inline-flex items-center gap-2 border px-3 text-sm ${draft.paper === p ? 'border-tungsten text-tungsten' : 'border-line'}`}>
                <input type="radio" name={`${id}-paper`} checked={draft.paper === p} onChange={() => set({ paper: p })} />{t(`paper.${p}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" className={tap}>{t('save')}</Button>
      </form>
    </Card>
  );
}

function ShareLink({ url, api, onChanged }: { url: string | null; api: ResumeApi; onChanged: (url: string | null) => void }) {
  const { t } = useT(NS);
  const [failed, setFailed] = useState(false);
  const flip = async (on: boolean) => {
    const r = await api.share(on);
    if (r === false) { setFailed(true); return; }
    setFailed(false);
    onChanged(r);
  };
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-display text-lg">{t('share.title')}</h2>
      {url ? (
        <>
          <p className="break-all text-sm"><a href={url} target="_blank" rel="noopener noreferrer" className="text-tungsten underline">{url}</a></p>
          <p className="text-xs text-muted">{t('share.on')}</p>
          <Button variant="secondary" className={tap} onClick={() => void flip(false)}>{t('share.stop')}</Button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">{t('share.off')}</p>
          <Button variant="secondary" className={tap} onClick={() => void flip(true)}>{t('share.start')}</Button>
        </>
      )}
      {failed && <p role="alert" className="text-sm text-danger">{t('share.failed')}</p>}
    </Card>
  );
}

function Preview({ html }: { html: string }) {
  const { t } = useT(NS);
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg">{t('preview.title')}</h2>
        <Button className={tap} onClick={() => frame.current?.contentWindow?.print()}>{t('preview.print')}</Button>
      </div>
      <iframe ref={frame} title={t('preview.frame')} srcDoc={html} sandbox="allow-modals allow-same-origin" className="h-[70vh] w-full border border-line bg-white" />
      <p className="text-xs text-muted">{t('preview.pdf')}</p>
    </div>
  );
}
