import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { getMembers } from '@/core/api';
import {
  GUIDE_IS_DEMO, GUIDE_NOT_CONNECTED, guideLog, guideOverview, LOG_ACTION_LABELS, requestGuideNote, saveGuideSettings, TRIGGER_LABELS,
  type GuideOverview, type GuideSettings, type GuideSettingsPatch,
} from '@/core/guide';
import { timeAgo } from '@/core/format';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, MockBadge, Notice, Skeleton, Switch } from '@/design-system';
import { Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { AiProviderCard } from './AiProviderCard';

const NUMBERS: { key: keyof GuideSettings; label: string; min: number; max: number }[] = [
  { key: 'dailyPostCap', label: 'Posts and comments a day', min: 0, max: 500 },
  { key: 'dailyMessageCap', label: 'Messages a day', min: 0, max: 500 },
  { key: 'dailyEmailCap', label: 'Emails a day', min: 0, max: 5000 },
  { key: 'memberMessageWeekCap', label: 'Guide messages a week per member', min: 0, max: 20 },
  { key: 'memberEmailWeekCap', label: 'Emails a week per member', min: 0, max: 7 },
  { key: 'memberEmailMonthCap', label: 'Emails a month per member', min: 0, max: 31 },
  { key: 'chatDailyLimit', label: 'Messages to guides a day per member', min: 0, max: 200 },
  { key: 'chatRetentionDays', label: 'Days to keep chats with guides', min: 30, max: 3650 },
];
/** Admin, AI guide (Super Admin): the settings every guide shares, the AI provider, a note to a member, and the log. Each guide is in Admin, Guides. */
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
  const { viewer } = useViewer();
  const headingId = useId();
  const ids = { spend: useId() };
  const [s, setS] = useState<GuideSettings>(overview.settings);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation((patch: GuideSettingsPatch) => saveGuideSettings(viewer, patch), () => setSaved(true));
  const put = <K extends keyof GuideSettings>(k: K, v: GuideSettings[K]) => { setSaved(false); setS((x) => ({ ...x, [k]: v })); };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-3xl">AI guides: shared settings</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Every guide is an AI account with no powers, shown with an “AI” tag unless you turn it off for that guide: it can’t approve anything, change settings, hide posts or read private Spaces and other people’s messages. Rules choose its work; it only writes the words, and every word is checked first. Each guide’s name, personality and Spaces are in <Link to="/admin?tab=guides" className="text-tungsten underline-offset-4 hover:underline">Admin, Guides</Link>. These limits are shared by all of them.</p>
        </div>
        {GUIDE_IS_DEMO && <MockBadge>Preview: nothing is written</MockBadge>}
      </div>
      <Notice>{GUIDE_NOT_CONNECTED}</Notice>
      <AiProviderCard />
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {([['Posts today', overview.today.posts], ['Messages today', overview.today.messages], ['Chat replies today', overview.today.chats], ['Emails today', overview.today.emails], ['Spend this month', `$${overview.spendThisMonth.toFixed(2)} of $${overview.settings.monthlySpendLimitUsd.toFixed(2)}`]] as const).map(([label, value]) => (
          <li key={label}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{label}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
        ))}
      </ul>
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); save.run(s); }}>
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-4">
            <div><p className="font-medium">The guides are {s.guideOn ? 'on' : 'off'}</p><p className="text-xs text-muted">The master switch. Off stops every guide, whatever its own switch says.</p></div>
            <Switch label="Guides on" checked={s.guideOn} onChange={(v) => put('guideOn', v)} />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
            <div><p className="text-sm">Guide emails</p><p className="text-xs text-muted">The switch for every guide email. Members can always turn them off in Settings.</p></div>
            <Switch label="Guide emails" checked={s.emailsOn} onChange={(v) => put('emailsOn', v)} />
          </div>
          <label htmlFor={ids.spend} className={labelClass}>Monthly spend limit (US dollars, every guide and the support helper together)
            <input id={ids.spend} type="number" min={0} max={10000} step="0.5" className={inputClass} value={s.monthlySpendLimitUsd} onChange={(e) => put('monthlySpendLimitUsd', Number(e.target.value))} />
          </label>
        </Card>
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <p className="font-medium sm:col-span-2">Limits, shared by every guide</p>
          {NUMBERS.map((n) => <NumberField key={n.key} label={n.label} min={n.min} max={n.max} value={Number(s[n.key])} onChange={(v) => put(n.key, v as never)} />)}
        </Card>
        <Errors errors={save.errors} />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={save.pending}>Save shared settings</Button>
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
      <p className="max-w-2xl text-sm text-muted">The default guide turns your note into a short email, signed by the guide (as AI, unless its tag is off). It goes only to members who allow guide emails, within the weekly and monthly limits.</p>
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
      <p className="text-sm text-muted">Every AI post, message, chat reply, email and support reply: which guide, what, to whom and why. Moderators can hide any AI post like any other.</p>
      {log.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
        <ol className="flex flex-col divide-y divide-line border border-line">
          {log.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:items-baseline sm:gap-4">
              <span className="w-32 shrink-0 text-xs text-muted"><time dateTime={e.at}>{timeAgo(e.at)}</time></span>
              <span className="w-40 shrink-0 font-medium">{LOG_ACTION_LABELS[e.action]}<span className="block text-xs font-normal text-muted">{TRIGGER_LABELS[e.trigger] ?? e.trigger}{e.feature === 'support' ? ' · Support helper' : e.guideName ? ` · ${e.guideName}` : ''}</span></span>
              <span className="min-w-0 flex-1">{e.member && <span className="text-muted">{e.member.displayName}: </span>}{e.summary}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
