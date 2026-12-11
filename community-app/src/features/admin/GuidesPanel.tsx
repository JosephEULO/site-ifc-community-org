import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { getSpaces, isModuleOn } from '@/core/api';
import {
  cleanSkillList, GUIDE_BEHAVIOURS, GUIDE_IS_DEMO, GUIDE_LIMITS, GUIDE_SCOPES, listGuides, NEW_GUIDE, saveGuide, TONE_PRESETS,
  type Guide, type GuidePatch, type GuideProvider,
} from '@/core/guide';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, Avatar, Button, Card, MockBadge, Notice, Skeleton, Switch } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { fmtNumber, t, useT } from '@/core/i18n';

/** Each label is GuideForm.providers.<id or "site"> in admin.json; hint is the default model. */
const PROVIDERS: { id: GuideProvider | ''; hint: string }[] = [
  { id: '', hint: '' },
  { id: 'anthropic', hint: 'claude-haiku-5-5' },
  { id: 'gemini', hint: 'gemini-3.1-flash-lite' },
  { id: 'openai', hint: 'gpt-5.4-mini' },
];

const statusOf = (g: Guide) => t(`admin:GuidesPanel.status.${g.scope === 'draft' ? 'draft' : !g.guideOn ? 'off' : g.live ? 'on' : 'waiting'}`);
const scopeLabel = (g: Guide) => t(`admin:GuideForm.scopes.${g.scope}.label`, { defaultValue: GUIDE_SCOPES.find((s) => s.id === g.scope)?.label ?? g.scope });
const toneLabel = (id: string | undefined) => (id ? t(`admin:GuideForm.tones.${id}.label`, { defaultValue: TONE_PRESETS.find((x) => x.id === id)?.label ?? id }) : '');

/** Admin, Guides (Super Admin): every AI guide, and a form to make or change one. */
export function GuidesPanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['guides', version], queryFn: () => listGuides(viewer), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>{t('GuidesPanel.adminOnly')}</Notice>;
  const current = editing && editing !== 'new' ? data.find((g) => g.id === editing) : undefined;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">{t('GuidesPanel.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t('GuidesPanel.intro')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {GUIDE_IS_DEMO && <MockBadge>{t('GuideSettingsForm.preview')}</MockBadge>}
          <Button type="button" onClick={() => setEditing('new')}>{t('GuidesPanel.new')}</Button>
        </div>
      </div>
      <ul aria-label={t('GuidesPanel.list')} className="grid gap-3 md:grid-cols-2">
        {data.map((g) => (
          <li key={g.id}>
            <Card className="flex h-full items-start gap-4 p-4">
              <Avatar member={{ displayName: g.name, avatar: g.avatar ?? { from: '#3a2f5c', to: '#0b0b0d', alt: g.name } }} size="md" />
              <div className="min-w-0 flex-1">
                <p className="font-medium"><Link to={`/guides/${g.handle}`} className="hover:text-tungsten">{g.name}</Link>{g.aiTagOn !== false && <AiBadge />}{g.isDefault && <span className="ms-2 text-xs text-muted">{t('GuidesPanel.default')}</span>}</p>
                <p className="text-xs text-muted">{statusOf(g)} · {scopeLabel(g)} · {toneLabel(g.tonePreset)}</p>
                <p className="mt-1 text-xs text-muted">{t('GuidesPanel.today', { posts: fmtNumber(g.today.posts), messages: fmtNumber(g.today.messages), chats: fmtNumber(g.today.chats) })}</p>
              </div>
              <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => setEditing(g.id)}>{t('common:edit')}{' '}<span className="sr-only">{g.name}</span></Button>
            </Card>
          </li>
        ))}
      </ul>
      {editing && <GuideForm key={editing} guide={current} onDone={() => setEditing(null)} />}
    </section>
  );
}

function GuideForm({ guide, onDone }: { guide?: Guide; onDone: () => void }) {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const creating = !guide;
  const headingId = useId();
  const ids = { name: useId(), bio: useId(), instructions: useId(), personality: useId(), provider: useId(), model: useId() };
  const [g, setG] = useState<GuidePatch>(guide ?? NEW_GUIDE);
  const [saved, setSaved] = useState(false);
  const { data: spaces = [] } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const save = useAdminMutation((patch: GuidePatch) => saveGuide(viewer, guide?.id ?? null, patch), () => { setSaved(true); if (creating) onDone(); });
  const put = <K extends keyof GuidePatch>(k: K, v: GuidePatch[K]) => { setSaved(false); setG((x) => ({ ...x, [k]: v })); };
  // Never the Lab (application-only); private Spaces only when ticked here.
  const choosable = spaces.filter((sp) => sp.visibility !== 'application');
  const community = g.scope === 'community';
  const tone = TONE_PRESETS.find((t) => t.id === g.tonePreset) ?? TONE_PRESETS[0]!;
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 id={headingId} className="font-display text-2xl">{creating ? t('GuidesPanel.new') : t('GuideForm.edit', { name: guide.name })}</h3>
        <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onDone}>{t('common:close')}</Button>
      </div>
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save.run(g); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.name} className={labelClass}>{t('GuideForm.name')}
            <input id={ids.name} className={inputClass} value={g.name ?? ''} maxLength={40} onChange={(e) => put('name', e.target.value)} />
          </label>
          <div className="flex items-center justify-between gap-4 self-end border border-line p-3">
            <div className="min-w-0"><p className="text-sm font-medium">{g.guideOn ? t('GuideForm.isOn') : t('GuideForm.isOff')}</p><p className="text-xs text-muted">{t('GuideForm.needsMaster')}</p></div>
            <Switch label={t('GuideForm.isOn')} checked={Boolean(g.guideOn)} onChange={(v) => put('guideOn', v)} />
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 border border-line p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">{g.aiTagOn !== false ? t('GuideForm.tagOn') : t('GuideForm.tagOff')} <span className="ms-1 text-muted">{g.name || t('GuidesPanel.new')}{g.aiTagOn !== false && <AiBadge />}</span></p>
            <p className="text-xs text-muted">{t('GuideForm.tagHint')}</p>
          </div>
          <Switch label={t('GuideForm.showTag')} checked={g.aiTagOn !== false} onChange={(v) => put('aiTagOn', v)} />
        </div>
        {/* TODO(picture): a guide's picture. The profile picture upload is tied to signing in as that member, and nobody signs
            in as a guide, so for now guides get an initials placeholder; the database already takes a picture (avatar). */}
        <p className="text-xs text-muted">{t('GuideForm.picture')}</p>
        <label htmlFor={ids.bio} className={labelClass}>{t('GuideForm.bio')} <span className="font-normal normal-case tracking-normal">{t('GuideForm.bioHint')}</span>
          <textarea id={ids.bio} className={inputClass} rows={2} maxLength={GUIDE_LIMITS.bio} value={g.bio ?? ''} onChange={(e) => put('bio', e.target.value)} />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">{t('GuideForm.where')}</legend>
          {GUIDE_SCOPES.map((s) => (
            <label key={s.id} className="flex items-start gap-2 text-sm">
              <input type="radio" name={`${headingId}-scope`} className="mt-1" checked={g.scope === s.id} onChange={() => put('scope', s.id)} />
              <span>{t(`GuideForm.scopes.${s.id}.label`, { defaultValue: s.label })}<span className="block text-xs text-muted">{t(`GuideForm.scopes.${s.id}.hint`, { defaultValue: s.hint })}</span></span>
            </label>
          ))}
        </fieldset>
        {g.scope !== 'draft' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="font-medium">{g.scope === 'all_open' ? t('GuideForm.privateSpaces') : t('GuideForm.itsSpaces')}</legend>
            <p className="text-xs text-muted">{t('GuideForm.neverLab')}</p>
            {choosable.filter((sp) => g.scope !== 'all_open' || sp.visibility === 'private').map((sp) => (
              <label key={sp.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={(g.spaceIds ?? []).includes(sp.id)} onChange={(e) => put('spaceIds', e.target.checked ? [...(g.spaceIds ?? []), sp.id] : (g.spaceIds ?? []).filter((x) => x !== sp.id))} />
                {sp.name}{sp.visibility === 'private' && <span className="text-xs text-muted">{t('private')}</span>}
              </label>
            ))}
          </fieldset>
        )}

        <label htmlFor={ids.instructions} className={labelClass}>{t('GuideForm.instructions')} <span className="font-normal normal-case tracking-normal">{t('GuideForm.instructionsHint')}</span>
          <textarea id={ids.instructions} className={inputClass} rows={4} maxLength={GUIDE_LIMITS.instructions} value={g.instructions ?? ''} onChange={(e) => put('instructions', e.target.value)} />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">{t('GuideForm.personality')}</legend>
          <p className="text-xs text-muted">{t('GuideForm.personalityHint')}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {TONE_PRESETS.map((tp) => (
              <label key={tp.id} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${headingId}-tone`} checked={g.tonePreset === tp.id} onChange={() => put('tonePreset', tp.id)} /> {toneLabel(tp.id)}
              </label>
            ))}
          </div>
          <p className="border-s-2 border-projector/50 ps-3 text-sm italic text-muted" aria-live="polite"><span className="sr-only">{t('GuideForm.sample')} </span>{t(`GuideForm.tones.${tone.id}.sample`, { defaultValue: tone.sample })}</p>
          <label htmlFor={ids.personality} className={labelClass}>{g.tonePreset === 'custom' ? t('GuideForm.ownWordsCustom') : t('GuideForm.ownWords')}
            <textarea id={ids.personality} className={inputClass} rows={2} maxLength={GUIDE_LIMITS.personality} value={g.personality ?? ''} onChange={(e) => put('personality', e.target.value)} />
          </label>
        </fieldset>

        <SkillsField skills={g.skills ?? []} onChange={(v) => put('skills', v)} />

        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.provider} className={labelClass}>{t('AiProviderCard.title')}
            <select id={ids.provider} className={inputClass} value={g.provider ?? ''} onChange={(e) => { const p = (e.target.value || null) as GuideProvider | null; setSaved(false); setG((x) => ({ ...x, provider: p, model: p ? PROVIDERS.find((o) => o.id === p)!.hint : null })); }}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{t(`GuideForm.providers.${p.id || 'site'}`)}</option>)}
            </select>
          </label>
          {g.provider && (
            <label htmlFor={ids.model} className={labelClass}>{t('AiProviderCard.model')}
              <input id={ids.model} className={`${inputClass} font-mono`} spellCheck={false} value={g.model ?? ''} onChange={(e) => put('model', e.target.value.trim() || null)} />
            </label>
          )}
        </div>
        {g.provider && <p className="-mt-3 text-xs text-muted">{t('GuideForm.priced')}</p>}

        <fieldset className="flex flex-col gap-3">
          <legend className="font-medium">{t('GuideForm.does')}</legend>
          {GUIDE_BEHAVIOURS.filter((b) => community || !b.community).map((b) => (
            <div key={b.key} className="flex items-center justify-between gap-4 border-t border-line pt-3 first-of-type:border-t-0">
              <div className="min-w-0"><p className="text-sm">{t(`GuideForm.behaviours.${b.key}.label`, { defaultValue: b.label })}</p><p className="text-xs text-muted">{t(`GuideForm.behaviours.${b.key}.hint`, { defaultValue: b.hint })}</p></div>
              <Switch label={t(`GuideForm.behaviours.${b.key}.label`, { defaultValue: b.label })} checked={Boolean(g[b.key])} onChange={(v) => put(b.key, v)} />
            </div>
          ))}
          {!community && <p className="text-xs text-muted">{t('GuideForm.communityOnly')}</p>}
        </fieldset>

        <Errors errors={save.errors} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.pending}>{creating ? t('GuideForm.make') : t('GuideForm.save')}</Button>
          <p role="status" className="text-sm text-muted">{saved ? t('savedDot') : ''}</p>
        </div>
      </form>
    </Card>
  );
}

/**
 * Guide skills (Joey, Dec 3, 2026): up to 12 short names of what this guide is especially good at. Kept on our site and
 * sent with every answer while the Guide skills switch is on, so whichever AI answers leans on the same things.
 */
function SkillsField({ skills, onChange }: { skills: string[]; onChange: (v: string[]) => void }) {
  const { t } = useT('admin');
  const inputId = useId();
  const [draft, setDraft] = useState('');
  const full = skills.length >= GUIDE_LIMITS.skills;
  const add = () => {
    const name = draft.trim().replace(/\s+/g, ' ');
    if (!name || full) return;
    onChange(cleanSkillList([...skills, name]));
    setDraft('');
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="font-medium">{t('GuideForm.skills')}</legend>
      <p className="text-xs text-muted">{t('GuideForm.skillsHint', { n: GUIDE_LIMITS.skills })}</p>
      {!isModuleOn('guide_skills') && (
        <p className="text-xs">{t('GuideForm.skillsOff')} <Link to="/admin?tab=modules" className="text-tungsten underline-offset-4 hover:underline">{t('FrontSite.openModules')}</Link></p>
      )}
      {skills.length > 0 && (
        <ul aria-label={t('GuideForm.skills')} className="flex flex-wrap gap-2">
          {skills.map((s) => (
            <li key={s} className="flex items-center gap-1 border border-line bg-surface-2 py-1 ps-3 pe-1 text-sm">
              {s}
              <button type="button" className="px-1.5 text-muted hover:text-tungsten" aria-label={t('GuideForm.removeSkill', { name: s })} onClick={() => onChange(skills.filter((x) => x !== s))}>×</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={inputId} className={`${labelClass} min-w-0 flex-1`}>{t('GuideForm.addSkill')}
          <input id={inputId} className={inputClass} value={draft} maxLength={GUIDE_LIMITS.skill} disabled={full} placeholder={t('GuideForm.skillPlaceholder')}
            onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        </label>
        <Button type="button" variant="secondary" className="px-3 py-2" disabled={full || !draft.trim()} onClick={add}>{t('GuideForm.add')}</Button>
      </div>
      {full && <p className="text-xs text-muted">{t('GuideForm.skillsFull', { n: GUIDE_LIMITS.skills })}</p>}
    </fieldset>
  );
}
