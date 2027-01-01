import { connectionsOn } from '@/core/connections';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { BACKEND, changeHandle, getHandleRules, getMySettings, isModuleOn, saveMySettings } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { MembershipSection } from '@/features/billing/MembershipSection';
import { HANDLE_CHANGE_DAYS, nextHandleChange } from '@/core/profile/handles';
import { followAccount, settingsFor, settingsKey, useSettingsStore, type Audience, type MemberSettings, type ThemeChoice } from '@/core/settings/settingsStore';
import type { Member } from '@/core/types';
import { OutreachSettings } from '@/features/outreach/OutreachSettings';
import { Button, ButtonLink, EmptyState, ErrorList, Icon, MockBadge, PageHeader, Skeleton, Switch, inputClass } from '@/design-system';
import { useRefreshSession } from '../account/SessionSync';
import { DataSection, SignInSection } from './AccountSections';
import { ShowConnectionsRow } from './ShowConnectionsRow';
import { Row, Section, selectClass } from './SettingsParts';
import { BlockedMembers } from '@/features/collab/MessagesPage';
import { ACCENTS, DEFAULT_ACCENT, useAccentPickerShown } from '@/core/settings/accent';
import { useThemesModuleOn } from '@/core/themes';
import { ThemePicker } from './ThemePicker';
import { fmtDate, useT } from '@/core/i18n';
import { LanguageSettingsSection } from '@/features/languages/LanguageSettingsSection';
import { EventActivitySection } from '@/features/engagement/EventActivitySection';
import { ScorecardSection } from '@/features/builder/ScorecardSection';
import { TourSettingsSection } from '@/features/tour/TourSettingsSection';

// Names and hints are in locales/<lang>/settings.json (Themes.<id>).
const THEMES: { id: ThemeChoice; icon: 'moon' | 'sun' | 'monitor' }[] = [
  { id: 'dark', icon: 'moon' },
  { id: 'light', icon: 'sun' },
  { id: 'system', icon: 'monitor' },
];

/**
 * The accent colour picker (member_accent module, Joey 2026-11-27). Each swatch shows its dark and light versions; the
 * pick changes only this member's view and is saved with their other settings. Hidden while the module is off.
 */
function AccentPicker({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const { t } = useT('settings');
  // Hidden while the switch is off, and while a colour theme other than Golden Hour is chosen (member_themes).
  if (!useAccentPickerShown()) return null;
  return (
    <fieldset className="mt-6">
      <legend className="mb-1 text-sm font-medium">{t('AccentPicker.legend')}</legend>
      <p className="mb-3 text-xs text-muted">{t('AccentPicker.hint')}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {ACCENTS.map((a) => {
          const on = settings.accent === a.id;
          return (
            <label key={a.id} className={clsx('flex cursor-pointer flex-col gap-2 border p-3 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tungsten', on ? 'border-tungsten bg-tungsten-soft' : 'border-line hover:border-tungsten/60')}>
              <input type="radio" name="accent" value={a.id} checked={on} onChange={() => save((s) => ({ ...s, accent: a.id }))} className="sr-only" />
              <span aria-hidden className="flex h-7 w-full overflow-hidden rounded-[var(--radius-card)] border border-line">
                <span className="flex-1" style={{ background: a.dark }} />
                <span className="flex-1" style={{ background: a.light }} />
              </span>
              <span className="min-w-0 break-words text-sm font-medium">
                {t(`Accents.${a.id}`)}
                {a.id === DEFAULT_ACCENT && <span className="ms-2 text-xs font-normal text-muted">{t('AccentPicker.default')}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function AppearanceSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const { t } = useT('settings');
  // Member themes (THEMES-001): with the switch on, the colour themes take the place of the dark / light / system choice.
  const themesOn = useThemesModuleOn();
  return (
    <Section title={t('AppearanceSection.title')} description={themesOn ? t('ThemePicker.description') : t('AppearanceSection.description')}>
      {themesOn ? <ThemePicker /> : <fieldset>
        <legend className="mb-3 text-sm font-medium">{t('AppearanceSection.theme')}</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((theme) => {
            const on = settings.theme === theme.id;
            return (
              <label key={theme.id} className={clsx('flex cursor-pointer items-start gap-3 border p-4 transition', on ? 'border-tungsten bg-tungsten-soft' : 'border-line hover:border-tungsten/60')}>
                <input type="radio" name="theme" value={theme.id} checked={on} onChange={() => save((s) => ({ ...s, theme: theme.id }))} className="mt-1 size-4 accent-[var(--color-tungsten)]" />
                <span className="min-w-0 break-words">
                  <span className="flex items-center gap-2 text-sm font-medium"><Icon name={theme.icon} className="size-4 shrink-0 text-tungsten" />{t(`Themes.${theme.id}.label`)}</span>
                  <span className="block text-xs text-muted">{t(`Themes.${theme.id}.hint`)}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>}
      <AccentPicker settings={settings} save={save} />
    </Section>
  );
}

function HandleSection({ memberId, handle, changedAt }: { memberId: string; handle: string; changedAt?: string }) {
  const { viewer } = useViewer();
  const { t } = useT('settings');
  const refreshSession = useRefreshSession();
  const [value, setValue] = useState(handle);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const { data: rules } = useQuery({ queryKey: ['handle-rules', memberId, changedAt], queryFn: () => getHandleRules(viewer), enabled: isModuleOn('handle_choice') });
  const again = nextHandleChange(changedAt);
  // One early change inside the 30 days (handle_choice, FOUNDER-001): the field stays open, and says so.
  const early = Boolean(again && rules?.earlyFix);
  const locked = early ? null : again;
  const lockedLabel = again ? fmtDate(again, { month: 'long', day: 'numeric', year: 'numeric' }) : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(null);
    setPending(true);
    const result = await changeHandle(viewer, memberId, value);
    setPending(false);
    if (!result.ok) return setErrors(result.errors);
    setErrors([]);
    setSaved(result.value.handle);
    await refreshSession((key) => key[0] === 'my-settings');
  }

  return (
    <Section title={t('HandleSection.title')} description={t('HandleSection.description', { count: HANDLE_CHANGE_DAYS })}>
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label htmlFor={inputId} className="flex flex-1 flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          {t('HandleSection.label')}
          <span dir="ltr" className="relative">
            <span aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm normal-case tracking-normal text-muted">@</span>
            <input
              id={inputId}
              value={value}
              onChange={(e) => setValue(e.target.value.toLowerCase())}
              disabled={Boolean(locked)}
              aria-invalid={errors.length > 0}
              aria-describedby={errors.length ? errorId : undefined}
              autoComplete="off"
              spellCheck={false}
              className={clsx(inputClass, 'ps-7 normal-case tracking-normal')}
            />
          </span>
        </label>
        <Button type="submit" disabled={pending || Boolean(locked) || value.trim() === handle}>{pending ? t('common:saving') : t('HandleSection.change')}</Button>
      </form>
      {locked && <p className="text-sm text-muted">{t('HandleSection.locked', { date: lockedLabel })}</p>}
      {early && <p className="text-sm text-muted">{t('HandleSection.earlyFix', { date: lockedLabel })}</p>}
      {errors.length > 0 && <ul id={errorId} role="alert" className="list-disc ps-5 text-sm text-danger">{errors.map((m) => <li key={m}>{m}</li>)}</ul>}
      {saved && <p role="status" className="text-sm text-tungsten">{t('HandleSection.saved', { handle: saved })}</p>}
    </Section>
  );
}

const AUDIENCES: Audience[] = ['everyone', 'shared', 'nobody'];

function NotificationsSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const { t } = useT('settings');
  const n = settings.notifications;
  const set = (key: keyof Omit<MemberSettings['notifications'], 'digest' | 'reachedOut'>) => (v: boolean) => save((s) => ({ ...s, notifications: { ...s.notifications, [key]: v } }));
  const digestId = useId();
  const reachedOutId = useId();
  const L = (k: string) => t(`NotificationsSection.${k}`);
  return (
    <Section anchor="notifications" title={L('title')} description={L('description')} badge={<MockBadge>{L('badge')}</MockBadge>}>
      <Row label={L('mentions')} hint={L('mentionsHint')}><Switch label={L('mentions')} checked={n.mentions} onChange={set('mentions')} /></Row>
      <Row label={L('comments')} hint={L('commentsHint')}><Switch label={L('comments')} checked={n.comments} onChange={set('comments')} /></Row>
      <Row label={L('events')} hint={L('eventsHint')}><Switch label={L('events')} checked={n.events} onChange={set('events')} /></Row>
      <Row label={L('spaceActivity')}><Switch label={L('spaceActivity')} checked={n.spaceActivity} onChange={set('spaceActivity')} /></Row>
      <Row label={L('messages')}><Switch label={L('messages')} checked={n.messages} onChange={set('messages')} /></Row>
      <Row label={L('live')} hint={L('liveHint')}><Switch label={L('live')} checked={n.live} onChange={set('live')} /></Row>
      <Row label={L('lab')} hint={L('labHint')}><Switch label={L('lab')} checked disabled onChange={() => {}} /></Row>
      <Row label={L('digest')}>
        <label htmlFor={digestId} className="sr-only">{L('digest')}</label>
        <select id={digestId} value={n.digest} onChange={(e) => save((s) => ({ ...s, notifications: { ...s.notifications, digest: e.target.value as MemberSettings['notifications']['digest'] } }))} className={selectClass}>
          <option value="daily">{L('daily')}</option>
          <option value="weekly">{L('weekly')}</option>
          <option value="off">{L('digestOff')}</option>
        </select>
      </Row>
      {/* member_notice_emails (NOTICE-001): hidden while the switch is off, and the choice is kept. */}
      {isModuleOn('member_notice_emails') && (
        <Row label={L('reachedOut')} hint={L('reachedOutHint')}>
          <label htmlFor={reachedOutId} className="sr-only">{L('reachedOut')}</label>
          <select id={reachedOutId} value={n.reachedOut} onChange={(e) => save((s) => ({ ...s, notifications: { ...s.notifications, reachedOut: e.target.value as MemberSettings['notifications']['reachedOut'] } }))} className={selectClass}>
            <option value="all">{L('reachedOutAll')}</option>
            <option value="no_likes">{L('reachedOutNoLikes')}</option>
            <option value="off">{L('digestOff')}</option>
          </select>
        </Row>
      )}
    </Section>
  );
}

/** The round chat button (chat_icon_setting, FOUNDER-001): on every page, or only in Messages. Hidden while the switch is off. */
function ChatButtonSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const { t } = useT('settings');
  if (!isModuleOn('chat_icon_setting')) return null;
  return (
    <Section title={t('ChatButtonSection.title')} description={t('ChatButtonSection.description')}>
      <Row label={t('ChatButtonSection.onlyInMessages')} hint={t('ChatButtonSection.onlyInMessagesHint')}>
        <Switch label={t('ChatButtonSection.onlyInMessages')} checked={settings.chat.iconOnlyInMessages} onChange={(v) => save((s) => ({ ...s, chat: { ...s.chat, iconOnlyInMessages: v } }))} />
      </Row>
    </Section>
  );
}

function PrivacySection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const { t } = useT('settings');
  const p = settings.privacy;
  const ids = { profile: useId(), tag: useId(), message: useId() };
  const setP = <K extends keyof MemberSettings['privacy']>(key: K, v: MemberSettings['privacy'][K]) => save((s) => ({ ...s, privacy: { ...s.privacy, [key]: v } }));
  const L = (k: string) => t(`PrivacySection.${k}`);
  return (
    <Section title={L('title')} description={L('description')}>
      <Row label={L('profile')} hint={p.profileVisibleTo === 'members' ? L('profileMembersHint') : L('profileEveryoneHint')}>
        <label htmlFor={ids.profile} className="sr-only">{L('profile')}</label>
        <select id={ids.profile} value={p.profileVisibleTo} onChange={(e) => setP('profileVisibleTo', e.target.value as MemberSettings['privacy']['profileVisibleTo'])} className={selectClass}>
          <option value="members">{L('membersOnly')}</option>
          <option value="everyone">{L('everyoneVisitors')}</option>
        </select>
      </Row>
      <Row label={L('tag')} hint={L('tagHint')}>
        <label htmlFor={ids.tag} className="sr-only">{L('tag')}</label>
        <select id={ids.tag} value={p.whoCanTag} onChange={(e) => setP('whoCanTag', e.target.value as Audience)} className={selectClass}>
          {AUDIENCES.map((a) => <option key={a} value={a}>{t(`Audiences.${a}`)}</option>)}
        </select>
      </Row>
      <Row label={L('message')}>
        <label htmlFor={ids.message} className="sr-only">{L('message')}</label>
        <select id={ids.message} value={p.whoCanMessage} onChange={(e) => setP('whoCanMessage', e.target.value as Audience)} className={selectClass}>
          {/* Connected members count like people in your Spaces (Joey, 2026-11-16). */}
          {AUDIENCES.map((a) => <option key={a} value={a}>{a === 'shared' && connectionsOn() ? t('Audiences.sharedAndConnections') : t(`Audiences.${a}`)}</option>)}
        </select>
      </Row>
      <Row label={L('blocked')} hint={L('blockedHint')}><BlockedMembers /></Row>
      <Row label={L('showLocation')}><Switch label={L('showLocation')} checked={p.showLocation} onChange={(v) => setP('showLocation', v)} /></Row>
      <Row label={L('showOnline')}><Switch label={L('showOnline')} checked={p.showOnline} onChange={(v) => setP('showOnline', v)} /></Row>
      <ShowConnectionsRow />
    </Section>
  );
}

/**
 * Saves settings to the member's account through '@/core/api' (the database row on the live site,
 * the demo store in the preview). The theme and accent colour are also kept in the browser, so they show
 * before sign-in finishes. Saves run one after another, and a refused save puts the last saved
 * settings back.
 */
function useAccountSettings(member: Member, loaded: MemberSettings) {
  const { viewer, account } = useViewer();
  const queryClient = useQueryClient();
  const keepInBrowser = useSettingsStore((s) => s.update);
  const [settings, setSettings] = useState(loaded);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [errors, setErrors] = useState<string[]>([]);
  const lastSaved = useRef(loaded);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const save = (patch: (s: MemberSettings) => MemberSettings) => {
    const next = patch(settings);
    const changed = { reachedOut: next.notifications.reachedOut !== settings.notifications.reachedOut };
    setSettings(next);
    setErrors([]);
    setStatus('saving');
    keepInBrowser(member.id, (s) => ({ ...s, theme: next.theme, accent: next.accent }));
    queue.current = queue.current.then(async () => {
      const result = await saveMySettings(viewer, next, changed);
      if (result.ok) {
        lastSaved.current = result.value;
        // The online dot and the chat button read this browser's copy on every page: keep it in step with the account.
        keepInBrowser(member.id, (s) => ({ ...followAccount(result.value)(s), theme: s.theme, accent: s.accent }));
        queryClient.setQueryData(['my-settings', account.id], result.value);
        setStatus('saved');
      } else {
        setErrors(result.errors);
        setSettings(lastSaved.current);
        keepInBrowser(member.id, (s) => ({ ...s, theme: lastSaved.current.theme, accent: lastSaved.current.accent }));
        setStatus('idle');
      }
    });
  };
  return { settings, save, status, errors };
}

function MemberSettingsView({ member, loaded, onDeleted }: { member: Member; loaded: MemberSettings; onDeleted: () => void }) {
  const { t } = useT('settings');
  const { settings, save, status, errors } = useAccountSettings(member, loaded);
  return (
    <>
      <p role="status" className="-mt-2 min-h-5 text-sm text-muted">{status === 'saving' ? t('common:saving') : status === 'saved' ? t('SettingsPage.savedToAccount') : ''}</p>
      <ErrorList errors={errors} title={t('SettingsPage.didntSave')} />
      {/* Language (Languages module): the picker and the automatic translation switch, first card on the page. */}
      <LanguageSettingsSection />
      <AppearanceSection settings={settings} save={save} />
      <MembershipSection memberId={member.id} />
      <HandleSection key={member.id} memberId={member.id} handle={member.handle} changedAt={member.handleChangedAt} />
      <NotificationsSection settings={settings} save={save} />
      <ChatButtonSection settings={settings} save={save} />
      {/* Guided tour and link descriptions (switches guided_tour, link_hints): show them or not. */}
      <TourSettingsSection />
      <OutreachSettings />
      <PrivacySection settings={settings} save={save} />
      <EventActivitySection />
      {/* Beta Builder points (switch beta_builder_scorecard): the member's own scorecard. */}
      <ScorecardSection />
      <SignInSection />
      <DataSection member={member} onDeleted={onDeleted} />
    </>
  );
}

/** Personal settings: appearance, membership, handle, notifications, privacy, sign-in and your data. */
export function SettingsPage() {
  const { viewer, account } = useViewer();
  const { t } = useT('settings');
  const member = viewer.member;
  const queryClient = useQueryClient();
  const byMember = useSettingsStore((s) => s.byMember);
  const update = useSettingsStore((s) => s.update);
  const [deleted, setDeleted] = useState(false);
  const { data: loaded } = useQuery({ queryKey: ['my-settings', account.id], queryFn: () => getMySettings(viewer), enabled: Boolean(member) });

  if (deleted) {
    return (
      <EmptyState page title={t('SettingsPage.deletedTitle')} action={<ButtonLink to="/">{t('SettingsPage.goHome')}</ButtonLink>}>
        {t('SettingsPage.deletedBody')}
      </EmptyState>
    );
  }

  // Visitors: only the theme, kept in this browser.
  const key = settingsKey(member?.id);

  return (
    <div>
      <PageHeader eyebrow={t('SettingsPage.eyebrow')} title={t('SettingsPage.title')} actions={BACKEND === 'mock' ? <MockBadge>{t('SettingsPage.previewBadge')}</MockBadge> : undefined}>
        {t('SettingsPage.intro')}
      </PageHeader>
      <div className="ifc-reading flex max-w-3xl flex-col gap-6">
        {member ? (
          loaded ? (
            <MemberSettingsView key={member.id} member={member} loaded={loaded} onDeleted={() => { setDeleted(true); void queryClient.invalidateQueries(); }} />
          ) : (
            <div role="status" aria-label={t('SettingsPage.loading')}><Skeleton className="h-64" /></div>
          )
        ) : (
          <>
            {/* Language (visitors too), above Appearance. */}
            <LanguageSettingsSection />
            <AppearanceSection settings={settingsFor(byMember, key)} save={(patch) => update(key, patch)} />
            <EmptyState title={t('SettingsPage.joinTitle')} action={<div className="flex flex-wrap justify-center gap-3"><ButtonLink to="/join">{t('SettingsPage.joinCollective')}</ButtonLink><ButtonLink to="/sign-in" variant="secondary">{t('SettingsPage.signIn')}</ButtonLink></div>}>
              {t('SettingsPage.joinBody')}
            </EmptyState>
          </>
        )}
      </div>
    </div>
  );
}
