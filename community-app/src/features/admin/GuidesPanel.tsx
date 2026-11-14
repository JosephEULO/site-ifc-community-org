import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { getSpaces } from '@/core/api';
import {
  GUIDE_BEHAVIOURS, GUIDE_IS_DEMO, GUIDE_LIMITS, GUIDE_SCOPES, listGuides, NEW_GUIDE, saveGuide, TONE_PRESETS,
  type Guide, type GuidePatch, type GuideProvider,
} from '@/core/guide';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, Avatar, Button, Card, MockBadge, Notice, Skeleton, Switch } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

const PROVIDERS: { id: GuideProvider | ''; label: string; hint: string }[] = [
  { id: '', label: 'The site’s AI provider', hint: '' },
  { id: 'anthropic', label: 'Claude (Anthropic)', hint: 'claude-haiku-5-5' },
  { id: 'gemini', label: 'Google Gemini', hint: 'gemini-3.1-flash-lite' },
  { id: 'openai', label: 'OpenAI', hint: 'gpt-5.4-mini' },
];

const statusOf = (g: Guide) => (g.scope === 'draft' ? 'Draft' : !g.guideOn ? 'Off' : g.live ? 'On' : 'On, waiting for the master switch');
const scopeLabel = (g: Guide) => GUIDE_SCOPES.find((s) => s.id === g.scope)?.label ?? g.scope;

/** Admin, Guides (Super Admin): every AI guide, and a form to make or change one. */
export function GuidesPanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['guides', version], queryFn: () => listGuides(viewer), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>Only the Super Admin sees the guides.</Notice>;
  const current = editing && editing !== 'new' ? data.find((g) => g.id === editing) : undefined;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">Guides</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Each guide is its own AI account with a name, a personality, instructions and the Spaces it works in. It never acts in Indie Film Lab, and has no powers. Its “AI” tag is on unless you turn it off. All guides share the limits and the spend limit in Admin, AI guide.</p>
        </div>
        <div className="flex items-center gap-3">
          {GUIDE_IS_DEMO && <MockBadge>Preview: nothing is written</MockBadge>}
          <Button type="button" onClick={() => setEditing('new')}>New guide</Button>
        </div>
      </div>
      <ul aria-label="Your guides" className="grid gap-3 md:grid-cols-2">
        {data.map((g) => (
          <li key={g.id}>
            <Card className="flex h-full items-start gap-4 p-4">
              <Avatar member={{ displayName: g.name, avatar: g.avatar ?? { from: '#3a2f5c', to: '#0b0b0d', alt: g.name } }} size="md" />
              <div className="min-w-0 flex-1">
                <p className="font-medium"><Link to={`/guides/${g.handle}`} className="hover:text-tungsten">{g.name}</Link>{g.aiTagOn !== false && <AiBadge />}{g.isDefault && <span className="ml-2 text-xs text-muted">Default</span>}</p>
                <p className="text-xs text-muted">{statusOf(g)} · {scopeLabel(g)} · {TONE_PRESETS.find((t) => t.id === g.tonePreset)?.label}</p>
                <p className="mt-1 text-xs text-muted">Today: {g.today.posts} posts, {g.today.messages} messages, {g.today.chats} chat replies</p>
              </div>
              <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => setEditing(g.id)}>Edit{' '}<span className="sr-only">{g.name}</span></Button>
            </Card>
          </li>
        ))}
      </ul>
      {editing && <GuideForm key={editing} guide={current} onDone={() => setEditing(null)} />}
    </section>
  );
}

function GuideForm({ guide, onDone }: { guide?: Guide; onDone: () => void }) {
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
        <h3 id={headingId} className="font-display text-2xl">{creating ? 'New guide' : `Edit ${guide.name}`}</h3>
        <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onDone}>Close</Button>
      </div>
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save.run(g); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.name} className={labelClass}>Name
            <input id={ids.name} className={inputClass} value={g.name ?? ''} maxLength={40} onChange={(e) => put('name', e.target.value)} />
          </label>
          <div className="flex items-center justify-between gap-4 self-end border border-line p-3">
            <div><p className="text-sm font-medium">This guide is {g.guideOn ? 'on' : 'off'}</p><p className="text-xs text-muted">It also needs the master switch in Admin, AI guide.</p></div>
            <Switch label="This guide is on" checked={Boolean(g.guideOn)} onChange={(v) => put('guideOn', v)} />
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 border border-line p-3">
          <div>
            <p className="text-sm font-medium">“AI” tag beside its name: {g.aiTagOn !== false ? 'on' : 'off'} <span className="ml-1 text-muted">{g.name || 'New guide'}{g.aiTagOn !== false && <AiBadge />}</span></p>
            <p className="text-xs text-muted">Off hides it everywhere: the feed, comments, Messages, Live, notifications and its emails. Two plain notes stay, because members chatting with it must be told it’s an AI: one line on its page (“Community guide powered by AI”) and a notice the first time a member opens a chat with it.</p>
          </div>
          <Switch label="Show the AI tag" checked={g.aiTagOn !== false} onChange={(v) => put('aiTagOn', v)} />
        </div>
        {/* TODO(picture): a guide's picture. The profile picture upload is tied to signing in as that member, and nobody signs
            in as a guide, so for now guides get an initials placeholder; the database already takes a picture (avatar). */}
        <p className="text-xs text-muted">Picture: an initials placeholder for now.</p>
        <label htmlFor={ids.bio} className={labelClass}>Short bio <span className="font-normal normal-case tracking-normal">On its profile. Say it’s an AI.</span>
          <textarea id={ids.bio} className={inputClass} rows={2} maxLength={GUIDE_LIMITS.bio} value={g.bio ?? ''} onChange={(e) => put('bio', e.target.value)} />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">Where it acts</legend>
          {GUIDE_SCOPES.map((s) => (
            <label key={s.id} className="flex items-start gap-2 text-sm">
              <input type="radio" name={`${headingId}-scope`} className="mt-1" checked={g.scope === s.id} onChange={() => put('scope', s.id)} />
              <span>{s.label}<span className="block text-xs text-muted">{s.hint}</span></span>
            </label>
          ))}
        </fieldset>
        {g.scope !== 'draft' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="font-medium">{g.scope === 'all_open' ? 'Private Spaces it also works in' : 'Its Spaces'}</legend>
            <p className="text-xs text-muted">Never Indie Film Lab. Private Spaces only if you tick them.</p>
            {choosable.filter((sp) => g.scope !== 'all_open' || sp.visibility === 'private').map((sp) => (
              <label key={sp.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={(g.spaceIds ?? []).includes(sp.id)} onChange={(e) => put('spaceIds', e.target.checked ? [...(g.spaceIds ?? []), sp.id] : (g.spaceIds ?? []).filter((x) => x !== sp.id))} />
                {sp.name}{sp.visibility === 'private' && <span className="text-xs text-muted">(private)</span>}
              </label>
            ))}
          </fieldset>
        )}

        <label htmlFor={ids.instructions} className={labelClass}>Instructions <span className="font-normal normal-case tracking-normal">What this guide is for. They come after the fixed safety rules and can’t change them.</span>
          <textarea id={ids.instructions} className={inputClass} rows={4} maxLength={GUIDE_LIMITS.instructions} value={g.instructions ?? ''} onChange={(e) => put('instructions', e.target.value)} />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">Personality</legend>
          <p className="text-xs text-muted">How it sounds, kept apart from what it does. It can’t make the guide a person: the “AI” tag always shows.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {TONE_PRESETS.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${headingId}-tone`} checked={g.tonePreset === t.id} onChange={() => put('tonePreset', t.id)} /> {t.label}
              </label>
            ))}
          </div>
          <p className="border-l-2 border-projector/50 pl-3 text-sm italic text-muted" aria-live="polite"><span className="sr-only">Sample line: </span>{tone.sample}</p>
          <label htmlFor={ids.personality} className={labelClass}>In your words {g.tonePreset === 'custom' ? '(needed for a custom tone)' : '(optional)'}
            <textarea id={ids.personality} className={inputClass} rows={2} maxLength={GUIDE_LIMITS.personality} value={g.personality ?? ''} onChange={(e) => put('personality', e.target.value)} />
          </label>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor={ids.provider} className={labelClass}>AI provider
            <select id={ids.provider} className={inputClass} value={g.provider ?? ''} onChange={(e) => { const p = (e.target.value || null) as GuideProvider | null; setSaved(false); setG((x) => ({ ...x, provider: p, model: p ? PROVIDERS.find((o) => o.id === p)!.hint : null })); }}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          {g.provider && (
            <label htmlFor={ids.model} className={labelClass}>Model
              <input id={ids.model} className={`${inputClass} font-mono`} spellCheck={false} value={g.model ?? ''} onChange={(e) => put('model', e.target.value.trim() || null)} />
            </label>
          )}
        </div>
        {g.provider && <p className="-mt-3 text-xs text-muted">Its calls are priced at that provider’s prices in Admin, AI guide, and count against the shared spend limit.</p>}

        <fieldset className="flex flex-col gap-3">
          <legend className="font-medium">What it does</legend>
          {GUIDE_BEHAVIOURS.filter((b) => community || !b.community).map((b) => (
            <div key={b.key} className="flex items-center justify-between gap-4 border-t border-line pt-3 first-of-type:border-t-0">
              <div><p className="text-sm">{b.label}</p><p className="text-xs text-muted">{b.hint}</p></div>
              <Switch label={b.label} checked={Boolean(g[b.key])} onChange={(v) => put(b.key, v)} />
            </div>
          ))}
          {!community && <p className="text-xs text-muted">Welcomes, introductions, milestones and emails are for a whole-community guide.</p>}
        </fieldset>

        <Errors errors={save.errors} />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={save.pending}>{creating ? 'Make guide' : 'Save guide'}</Button>
          <p role="status" className="text-sm text-muted">{saved ? 'Saved.' : ''}</p>
        </div>
      </form>
    </Card>
  );
}
