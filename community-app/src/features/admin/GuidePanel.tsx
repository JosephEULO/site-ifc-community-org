import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { getMembers, getSpaces } from '@/core/api';
import {
  GUIDE_IS_DEMO, GUIDE_NOT_CONNECTED, guideLog, guideOverview, LOG_ACTION_LABELS, requestGuideNote, saveGuideSettings, TRIGGER_LABELS,
  type GuideOverview, type GuideSettings, type GuideSettingsPatch,
} from '@/core/guide';
import { timeAgo } from '@/core/format';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { AiBadge, Button, Card, MockBadge, Notice, Skeleton, Switch } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

const BEHAVIOURS: { key: keyof GuideSettings; label: string; hint: string }[] = [
  { key: 'welcomeOn', label: 'Welcome newcomers', hint: 'A short post that mentions them and suggests two or three people and Spaces.' },
  { key: 'introductionsOn', label: 'Introduce members', hint: 'By message, to members who share a role or the city they show, when both allow it.' },
  { key: 'startersOn', label: 'Start conversations', hint: 'An open question a few times a week in each of its Spaces.' },
  { key: 'nudgesOn', label: 'Nudge unanswered questions', hint: 'Mentions a few members who wrote about the same topic and allow tags.' },
  { key: 'milestonesOn', label: 'Celebrate milestones', hint: 'A first post, a Rough Cut or film shared, a join anniversary. Lab decisions are never announced.' },
  { key: 'repliesOn', label: 'Reply when mentioned', hint: 'When someone mentions it or answers one of its posts.' },
];
const NUMBERS: { key: keyof GuideSettings; label: string; min: number; max: number }[] = [
  { key: 'dailyPostCap', label: 'Posts and comments a day', min: 0, max: 500 },
  { key: 'dailyMessageCap', label: 'Messages a day', min: 0, max: 500 },
  { key: 'dailyEmailCap', label: 'Emails a day', min: 0, max: 5000 },
  { key: 'memberMessageWeekCap', label: 'Messages a week per member', min: 0, max: 20 },
  { key: 'memberEmailWeekCap', label: 'Emails a week per member', min: 0, max: 7 },
  { key: 'memberEmailMonthCap', label: 'Emails a month per member', min: 0, max: 31 },
  { key: 'introductionsPerWeek', label: 'Introductions a week', min: 0, max: 100 },
  { key: 'startersPerWeek', label: 'Conversation starters a week', min: 0, max: 21 },
  { key: 'nudgeAfterHours', label: 'Hours before a nudge', min: 1, max: 168 },
  { key: 'checkinAfterDays', label: 'Days away before a check-in email', min: 7, max: 365 },
];
const MODELS = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (lower cost, the default)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (stronger writing, about 20 times the cost)' },
];

/** Admin, AI guide (Super Admin): the guide's name, tone, Spaces, behaviours, caps and spend limit, a note to a member, and the log. */
export function GuidePanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['guide-overview', version], queryFn: () => guideOverview(viewer), placeholderData: keepPreviousData });
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>Only the Super Admin sees the guide’s settings.</Notice>;
  return (
    <div className="flex flex-col gap-10">
      <GuideSettingsForm overview={data} />
      <NoteForm />
      <GuideLogList />
    </div>
  );
}

function GuideSettingsForm({ overview }: { overview: GuideOverview }) {
  const { viewer, account } = useViewer();
  const headingId = useId();
  const ids = { name: useId(), tone: useId(), model: useId(), spend: useId() };
  const [s, setS] = useState<GuideSettings>(overview.settings);
  const [name, setName] = useState(overview.name);
  const [spaceIds, setSpaceIds] = useState<string[]>(overview.spaceIds);
  const [saved, setSaved] = useState(false);
  const { data: spaces = [] } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const save = useAdminMutation((patch: GuideSettingsPatch) => saveGuideSettings(viewer, patch), () => setSaved(true));
  const put = <K extends keyof GuideSettings>(k: K, v: GuideSettings[K]) => { setSaved(false); setS((x) => ({ ...x, [k]: v })); };
  const choosable = spaces.filter((sp) => sp.visibility !== 'application');
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">AI community guide</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">An AI account, always marked “AI”, with no powers: it can’t approve anything, change settings, hide posts or read private Spaces and messages. Rules choose who it welcomes, introduces and nudges; it only writes the words, and every word is checked before it’s posted.</p>
        </div>
        {GUIDE_IS_DEMO && <MockBadge>Preview: nothing is written</MockBadge>}
      </div>
      <Notice>{GUIDE_NOT_CONNECTED}</Notice>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {([['Posts today', overview.today.posts], ['Messages today', overview.today.messages], ['Emails today', overview.today.emails], ['Spend this month', `$${overview.spendThisMonth.toFixed(2)} of $${overview.settings.monthlySpendLimitUsd.toFixed(2)}`]] as const).map(([label, value]) => (
          <li key={label}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{label}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
        ))}
      </ul>
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); save.run({ ...s, name, spaceIds }); }}>
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-4">
            <div><p className="font-medium">The guide is {s.guideOn ? 'on' : 'off'}</p><p className="text-xs text-muted">The site-wide off switch for everything the guide does.</p></div>
            <Switch label="Guide on" checked={s.guideOn} onChange={(v) => put('guideOn', v)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor={ids.name} className={labelClass}>Name <span className="font-normal normal-case tracking-normal">Shown with the “AI” tag: {name || 'Community guide'}<AiBadge /></span>
              <input id={ids.name} className={inputClass} value={name} maxLength={40} onChange={(e) => { setSaved(false); setName(e.target.value); }} />
            </label>
            <label htmlFor={ids.model} className={labelClass}>Claude model
              <select id={ids.model} className={inputClass} value={s.model} onChange={(e) => put('model', e.target.value)}>
                {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                {!MODELS.some((m) => m.id === s.model) && <option value={s.model}>{s.model}</option>}
              </select>
            </label>
          </div>
          <label htmlFor={ids.tone} className={labelClass}>Tone<textarea id={ids.tone} className={inputClass} rows={2} maxLength={300} value={s.tone} onChange={(e) => put('tone', e.target.value)} /></label>
          <label htmlFor={ids.spend} className={labelClass}>Monthly spend limit (US dollars, the guide and the support helper together)
            <input id={ids.spend} type="number" min={0} max={10000} step="0.5" className={inputClass} value={s.monthlySpendLimitUsd} onChange={(e) => put('monthlySpendLimitUsd', Number(e.target.value))} />
          </label>
        </Card>
        <Card className="flex flex-col gap-3 p-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="font-medium">Where it’s active</legend>
            <p className="text-xs text-muted">The Lounge to start with. It never acts in Indie Film Lab, and private Spaces only if you add them.</p>
            {choosable.map((sp) => (
              <label key={sp.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={spaceIds.includes(sp.id)} onChange={(e) => { setSaved(false); setSpaceIds((ids2) => (e.target.checked ? [...ids2, sp.id] : ids2.filter((x) => x !== sp.id))); }} />
                {sp.name}{sp.visibility === 'private' && <span className="text-xs text-muted">(private)</span>}
              </label>
            ))}
          </fieldset>
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <p className="font-medium">What it does</p>
          {BEHAVIOURS.map((b) => (
            <div key={b.key} className="flex items-center justify-between gap-4 border-t border-line pt-3 first-of-type:border-t-0">
              <div><p className="text-sm">{b.label}</p><p className="text-xs text-muted">{b.hint}</p></div>
              <Switch label={b.label} checked={Boolean(s[b.key])} onChange={(v) => put(b.key, v as never)} />
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
            <div><p className="text-sm">Guide emails</p><p className="text-xs text-muted">The site-wide switch for every guide email. Members can always turn them off in Settings.</p></div>
            <Switch label="Guide emails" checked={s.emailsOn} onChange={(v) => put('emailsOn', v)} />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
            <div><p className="text-sm">Welcome email</p><p className="text-xs text-muted">A day after someone verifies their email address.</p></div>
            <Switch label="Welcome email" checked={s.welcomeEmailOn} onChange={(v) => put('welcomeEmailOn', v)} />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
            <div><p className="text-sm">Check-in email</p><p className="text-xs text-muted">After a member has been away for the days set below.</p></div>
            <Switch label="Check-in email" checked={s.checkinEmailOn} onChange={(v) => put('checkinEmailOn', v)} />
          </div>
        </Card>
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <p className="font-medium sm:col-span-2">Limits</p>
          {NUMBERS.map((n) => <NumberField key={n.key} label={n.label} min={n.min} max={n.max} value={Number(s[n.key])} onChange={(v) => put(n.key, v as never)} />)}
        </Card>
        <Errors errors={save.errors} />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={save.pending}>Save guide settings</Button>
          <p role="status" className="text-sm text-muted">{saved ? 'Saved.' : ''}</p>
        </div>
      </form>
    </section>
  );
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const id = useId();
  return <label htmlFor={id} className={labelClass}>{label}<input id={id} type="number" min={min} max={max} className={inputClass} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}

function NoteForm() {
  const { viewer } = useViewer();
  const headingId = useId();
  const ids = { member: useId(), note: useId() };
  const { data: members = [] } = useQuery({ queryKey: ['guide-note-members'], queryFn: () => getMembers({}, viewer) });
  const [memberId, setMemberId] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const send = useAdminMutation(() => requestGuideNote(viewer, memberId, note), () => { setSent(true); setNote(''); });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">Ask the guide to write to a member</h2>
      <p className="max-w-2xl text-sm text-muted">The guide turns your note into a short email, signed as the AI guide. It goes only to members who allow guide emails, within the weekly and monthly limits.</p>
      <form className="flex max-w-2xl flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setSent(false); send.run(undefined); }}>
        <label htmlFor={ids.member} className={labelClass}>Member
          <select id={ids.member} className={inputClass} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">Choose a member</option>
            {members.filter((m) => !m.isAi && m.id !== viewer.member?.id).map((m) => <option key={m.id} value={m.id}>{m.displayName} (@{m.handle})</option>)}
          </select>
        </label>
        <label htmlFor={ids.note} className={labelClass}>What it’s about<textarea id={ids.note} className={inputClass} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <Errors errors={send.errors} />
        {sent && <Notice tone="success">Asked. It’s in the guide’s queue and the log.</Notice>}
        <div><Button type="submit" variant="secondary" disabled={send.pending || !memberId}>Ask the guide</Button></div>
      </form>
    </section>
  );
}

function GuideLogList() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: log = [] } = useQuery({ queryKey: ['guide-log', version], queryFn: async () => (await guideLog(viewer, 100)) ?? [], placeholderData: keepPreviousData });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">Guide log</h2>
      <p className="text-sm text-muted">Every AI post, message, email and support reply: what, to whom and why. Moderators can hide any AI post like any other.</p>
      {log.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
        <ol className="flex flex-col divide-y divide-line border border-line">
          {log.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:items-baseline sm:gap-4">
              <span className="w-32 shrink-0 text-xs text-muted"><time dateTime={e.at}>{timeAgo(e.at)}</time></span>
              <span className="w-40 shrink-0 font-medium">{LOG_ACTION_LABELS[e.action]}<span className="block text-xs font-normal text-muted">{TRIGGER_LABELS[e.trigger] ?? e.trigger}{e.feature === 'support' ? ' · Support helper' : ''}</span></span>
              <span className="min-w-0 flex-1">{e.member && <span className="text-muted">{e.member.displayName}: </span>}{e.summary}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
