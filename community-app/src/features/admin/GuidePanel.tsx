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
import { AiFailoverCard } from './AiFailoverCard';
import { fmtMoney, fmtNumber, Trans, useT } from '@/core/i18n';

/** The shared limits; each label is GuideSettingsForm.numbers.<key> in admin.json. */
const NUMBERS: { key: keyof GuideSettings; min: number; max: number }[] = [
  { key: 'dailyPostCap', min: 0, max: 500 },
  { key: 'dailyMessageCap', min: 0, max: 500 },
  { key: 'dailyEmailCap', min: 0, max: 5000 },
  { key: 'memberMessageWeekCap', min: 0, max: 20 },
  { key: 'memberEmailWeekCap', min: 0, max: 7 },
  { key: 'memberEmailMonthCap', min: 0, max: 31 },
  { key: 'chatDailyLimit', min: 0, max: 200 },
  { key: 'chatRetentionDays', min: 30, max: 3650 },
];
/** Admin, AI guide (Super Admin): the settings every guide shares, the AI provider, a note to a member, and the log. Each guide is in Admin, Guides. */
export function GuidePanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['guide-overview', version], queryFn: () => guideOverview(viewer), placeholderData: keepPreviousData });
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <Notice>{t('GuidePanel.adminOnly')}</Notice>;
  return (
    <div className="flex flex-col gap-10">
      <GuideSettingsForm overview={data} />
      <NoteForm />
      <GuideLogList />
    </div>
  );
}

function GuideSettingsForm({ overview }: { overview: GuideOverview }) {
  const { t } = useT('admin');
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
          <h2 id={headingId} className="font-display text-3xl">{t('GuideSettingsForm.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted"><Trans t={t} i18nKey="GuideSettingsForm.intro" components={{ a: <Link to="/admin?tab=guides" className="text-tungsten underline-offset-4 hover:underline" /> }} /></p>
        </div>
        {GUIDE_IS_DEMO && <MockBadge>{t('GuideSettingsForm.preview')}</MockBadge>}
      </div>
      <Notice>{t('GuideSettingsForm.notConnected', { defaultValue: GUIDE_NOT_CONNECTED })}</Notice>
      <AiProviderCard />
      <AiFailoverCard />
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {([['postsToday', fmtNumber(overview.today.posts)], ['messagesToday', fmtNumber(overview.today.messages)], ['chatsToday', fmtNumber(overview.today.chats)], ['emailsToday', fmtNumber(overview.today.emails)], ['spend', t('GuideSettingsForm.spendOf', { spent: fmtMoney(overview.spendThisMonth), limit: fmtMoney(overview.settings.monthlySpendLimitUsd) })]] as const).map(([key, value]) => (
          <li key={key}><Card className="p-4"><p className="break-words text-xs uppercase tracking-wider text-muted">{t(`GuideSettingsForm.stats.${key}`)}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
        ))}
      </ul>
      <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); save.run(s); }}>
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0"><p className="font-medium">{s.guideOn ? t('GuideSettingsForm.guidesOn') : t('GuideSettingsForm.guidesOff')}</p><p className="text-xs text-muted">{t('GuideSettingsForm.masterHint')}</p></div>
            <Switch label={t('GuideSettingsForm.guidesSwitch')} checked={s.guideOn} onChange={(v) => put('guideOn', v)} />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
            <div className="min-w-0"><p className="text-sm">{t('GuideSettingsForm.emails')}</p><p className="text-xs text-muted">{t('GuideSettingsForm.emailsHint')}</p></div>
            <Switch label={t('GuideSettingsForm.emails')} checked={s.emailsOn} onChange={(v) => put('emailsOn', v)} />
          </div>
          <label htmlFor={ids.spend} className={labelClass}>{t('GuideSettingsForm.spendLimit')}
            <input id={ids.spend} type="number" min={0} max={10000} step="0.5" className={inputClass} value={s.monthlySpendLimitUsd} onChange={(e) => put('monthlySpendLimitUsd', Number(e.target.value))} />
          </label>
        </Card>
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <p className="font-medium sm:col-span-2">{t('GuideSettingsForm.limits')}</p>
          {NUMBERS.map((n) => <NumberField key={n.key} label={t(`GuideSettingsForm.numbers.${n.key}`)} min={n.min} max={n.max} value={Number(s[n.key])} onChange={(v) => put(n.key, v as never)} />)}
        </Card>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.pending}>{t('GuideSettingsForm.save')}</Button>
          <p role="status" className="text-sm text-muted">{saved ? t('savedDot') : ''}</p>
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
  const { t } = useT('admin');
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
      <h2 id={headingId} className="font-display text-2xl">{t('NoteForm.title')}</h2>
      <p className="max-w-2xl text-sm text-muted">{t('NoteForm.intro')}</p>
      <form className="flex max-w-2xl flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setSent(false); send.run(undefined); }}>
        <label htmlFor={ids.member} className={labelClass}>{t('NoteForm.member')}
          <select id={ids.member} className={inputClass} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">{t('chooseMember')}</option>
            {members.filter((m) => !m.isAi && m.id !== viewer.member?.id).map((m) => <option key={m.id} value={m.id}>{m.displayName} (@{m.handle})</option>)}
          </select>
        </label>
        <label htmlFor={ids.note} className={labelClass}>{t('NoteForm.about')}<textarea id={ids.note} className={inputClass} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <Errors errors={send.errors} />
        {sent && <Notice tone="success">{t('NoteForm.sent')}</Notice>}
        <div><Button type="submit" variant="secondary" disabled={send.pending || !memberId}>{t('NoteForm.submit')}</Button></div>
      </form>
    </section>
  );
}

function GuideLogList() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: log = [] } = useQuery({ queryKey: ['guide-log', version], queryFn: async () => (await guideLog(viewer, 100)) ?? [], placeholderData: keepPreviousData });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="font-display text-2xl">{t('GuideLog.title')}</h2>
      <p className="text-sm text-muted">{t('GuideLog.intro')}</p>
      {log.length === 0 ? <p className="text-sm text-muted">{t('GuideLog.empty')}</p> : (
        <ol className="flex flex-col divide-y divide-line border border-line">
          {log.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:items-baseline sm:gap-4">
              <span className="shrink-0 text-xs text-muted sm:w-32"><time dateTime={e.at}>{timeAgo(e.at)}</time></span>
              <span className="shrink-0 break-words font-medium sm:w-40">{t(`GuideLog.actions.${e.action}`, { defaultValue: LOG_ACTION_LABELS[e.action] })}<span className="block text-xs font-normal text-muted">{t(`GuideLog.triggers.${e.trigger}`, { defaultValue: TRIGGER_LABELS[e.trigger] ?? e.trigger })}{e.feature === 'support' ? ` · ${t('GuideLog.supportHelper')}` : e.guideName ? ` · ${e.guideName}` : ''}</span></span>
              <span className="min-w-0 flex-1">{e.member && <span className="text-muted">{e.member.displayName}: </span>}{e.summary}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
