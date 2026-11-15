import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { BACKEND, changeHandle, getMySettings, saveMySettings } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { MembershipSection } from '@/features/billing/MembershipSection';
import { HANDLE_CHANGE_DAYS, nextHandleChange } from '@/core/profile/handles';
import { settingsFor, settingsKey, useSettingsStore, type Audience, type MemberSettings, type ThemeChoice } from '@/core/settings/settingsStore';
import type { Member } from '@/core/types';
import { Button, ButtonLink, EmptyState, ErrorList, Icon, MockBadge, PageHeader, Skeleton, Switch, inputClass } from '@/design-system';
import { useRefreshSession } from '../account/SessionSync';
import { DataSection, SignInSection } from './AccountSections';
import { Row, Section, selectClass } from './SettingsParts';
import { BlockedMembers } from '@/features/collab/MessagesPage';
import { defaultLayout, useLayout, useLayoutStore, type LayoutChoice } from '@/core/layout';

const THEMES: { id: ThemeChoice; label: string; hint: string; icon: 'moon' | 'sun' | 'monitor' }[] = [
  { id: 'dark', label: 'Dark', hint: 'The Collective look', icon: 'moon' },
  { id: 'light', label: 'Light', hint: 'Off-white with darker gold', icon: 'sun' },
  { id: 'system', label: 'Match my device', hint: 'Follows your device setting', icon: 'monitor' },
];

const LAYOUT_OPTIONS: { id: LayoutChoice; label: string; hint: string }[] = [
  { id: 'studio', label: 'Studio', hint: 'Charcoal and gold, photo headers, the new top bar' },
  { id: 'calm', label: 'Calm', hint: 'Grouped menu, fewer lines, a lighter Home page' },
  { id: 'classic', label: 'Classic', hint: 'Every menu item listed, framed cards, the big Home banner' },
];

/** The layout module's picker. Kept in this browser; nothing is saved to the account. */
function LayoutPicker() {
  const layout = useLayout();
  const setChoice = useLayoutStore((s) => s.setChoice);
  return (
    <fieldset className="mt-6">
      <legend className="mb-3 text-sm font-medium">Layout</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {LAYOUT_OPTIONS.map((o) => {
          const on = layout === o.id;
          return (
            <label key={o.id} className={clsx('flex cursor-pointer items-start gap-3 border p-4 transition', on ? 'border-tungsten bg-tungsten-soft' : 'border-line hover:border-tungsten/60')}>
              <input type="radio" name="layout" value={o.id} checked={on} onChange={() => setChoice(o.id === defaultLayout() ? null : o.id)} className="mt-1 size-4 accent-[var(--color-tungsten)]" />
              <span>
                <span className="block text-sm font-medium">{o.label}{o.id === defaultLayout() && <span className="ml-2 text-xs font-normal text-muted">Default</span>}</span>
                <span className="block text-xs text-muted">{o.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function AppearanceSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  return (
    <Section title="Appearance" description="Dark is the default. Your choice is remembered for this account.">
      <fieldset>
        <legend className="mb-3 text-sm font-medium">Theme</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((t) => {
            const on = settings.theme === t.id;
            return (
              <label key={t.id} className={clsx('flex cursor-pointer items-start gap-3 border p-4 transition', on ? 'border-tungsten bg-tungsten-soft' : 'border-line hover:border-tungsten/60')}>
                <input type="radio" name="theme" value={t.id} checked={on} onChange={() => save((s) => ({ ...s, theme: t.id }))} className="mt-1 size-4 accent-[var(--color-tungsten)]" />
                <span>
                  <span className="flex items-center gap-2 text-sm font-medium"><Icon name={t.icon} className="size-4 text-tungsten" />{t.label}</span>
                  <span className="block text-xs text-muted">{t.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <LayoutPicker />
    </Section>
  );
}

function HandleSection({ memberId, handle, changedAt }: { memberId: string; handle: string; changedAt?: string }) {
  const { viewer } = useViewer();
  const refreshSession = useRefreshSession();
  const [value, setValue] = useState(handle);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const locked = nextHandleChange(changedAt);
  const lockedLabel = locked?.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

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
    <Section title="Handle" description={`Your @name for mentions and your profile address. You can change it once every ${HANDLE_CHANGE_DAYS} days.`}>
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label htmlFor={inputId} className="flex flex-1 flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          Handle
          <span className="relative">
            <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm normal-case tracking-normal text-muted">@</span>
            <input
              id={inputId}
              value={value}
              onChange={(e) => setValue(e.target.value.toLowerCase())}
              disabled={Boolean(locked)}
              aria-invalid={errors.length > 0}
              aria-describedby={errors.length ? errorId : undefined}
              autoComplete="off"
              spellCheck={false}
              className={clsx(inputClass, 'pl-7 normal-case tracking-normal')}
            />
          </span>
        </label>
        <Button type="submit" disabled={pending || Boolean(locked) || value.trim() === handle}>{pending ? 'Saving…' : 'Change handle'}</Button>
      </form>
      {locked && <p className="text-sm text-muted">You changed your handle recently. You can change it again on {lockedLabel}.</p>}
      {errors.length > 0 && <ul id={errorId} role="alert" className="list-disc pl-5 text-sm text-danger">{errors.map((m) => <li key={m}>{m}</li>)}</ul>}
      {saved && <p role="status" className="text-sm text-tungsten">Your handle is now @{saved}.</p>}
    </Section>
  );
}

const AUDIENCES: { id: Audience; label: string }[] = [
  { id: 'everyone', label: 'Any member' },
  { id: 'shared', label: 'People in my Spaces' },
  { id: 'nobody', label: 'Nobody' },
];

function NotificationsSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const n = settings.notifications;
  const set = (key: keyof Omit<MemberSettings['notifications'], 'digest'>) => (v: boolean) => save((s) => ({ ...s, notifications: { ...s.notifications, [key]: v } }));
  const digestId = useId();
  return (
    <Section anchor="notifications" title="Notifications" description="Choose what you hear about." badge={<MockBadge>Delivery arrives in Phase 2</MockBadge>}>
      <Row label="Mentions" hint="When someone tags you in a post, comment, event or project."><Switch label="Mentions" checked={n.mentions} onChange={set('mentions')} /></Row>
      <Row label="Comments and replies" hint="On your posts and threads you joined."><Switch label="Comments and replies" checked={n.comments} onChange={set('comments')} /></Row>
      <Row label="Events and workshops" hint="Reminders for events you RSVP to."><Switch label="Events and workshops" checked={n.events} onChange={set('events')} /></Row>
      <Row label="New posts in my Spaces"><Switch label="New posts in my Spaces" checked={n.spaceActivity} onChange={set('spaceActivity')} /></Row>
      <Row label="New messages"><Switch label="New messages" checked={n.messages} onChange={set('messages')} /></Row>
      <Row label="Live sessions in my Spaces" hint="When someone goes live in a Space you belong to."><Switch label="Live sessions in my Spaces" checked={n.live} onChange={set('live')} /></Row>
      <Row label="Lab application updates" hint="Always on, so you never miss a decision."><Switch label="Lab application updates" checked disabled onChange={() => {}} /></Row>
      <Row label="Email summary">
        <label htmlFor={digestId} className="sr-only">Email summary</label>
        <select id={digestId} value={n.digest} onChange={(e) => save((s) => ({ ...s, notifications: { ...s.notifications, digest: e.target.value as MemberSettings['notifications']['digest'] } }))} className={selectClass}>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="off">Off</option>
        </select>
      </Row>
    </Section>
  );
}

function PrivacySection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const p = settings.privacy;
  const ids = { profile: useId(), tag: useId(), message: useId() };
  const setP = <K extends keyof MemberSettings['privacy']>(key: K, v: MemberSettings['privacy'][K]) => save((s) => ({ ...s, privacy: { ...s.privacy, [key]: v } }));
  return (
    <Section title="Privacy" description="Who can see you and reach you. Your email and phone are never shown to members.">
      <Row label="Who can see my profile" hint={p.profileVisibleTo === 'members' ? 'Visitors who aren’t signed in see only your name, picture and roles, with a prompt to sign in.' : 'Anyone can see your whole profile, even without signing in.'}>
        <label htmlFor={ids.profile} className="sr-only">Who can see my profile</label>
        <select id={ids.profile} value={p.profileVisibleTo} onChange={(e) => setP('profileVisibleTo', e.target.value as MemberSettings['privacy']['profileVisibleTo'])} className={selectClass}>
          <option value="members">Members only</option>
          <option value="everyone">Everyone, including visitors</option>
        </select>
      </Row>
      <Row label="Who can tag me" hint="You can always remove a tag of yourself.">
        <label htmlFor={ids.tag} className="sr-only">Who can tag me</label>
        <select id={ids.tag} value={p.whoCanTag} onChange={(e) => setP('whoCanTag', e.target.value as Audience)} className={selectClass}>
          {AUDIENCES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </Row>
      <Row label="Who can message me">
        <label htmlFor={ids.message} className="sr-only">Who can message me</label>
        <select id={ids.message} value={p.whoCanMessage} onChange={(e) => setP('whoCanMessage', e.target.value as Audience)} className={selectClass}>
          {AUDIENCES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </Row>
      <Row label="Blocked members" hint="Blocked members can’t message you, and you can’t message them."><BlockedMembers /></Row>
      <Row label="Show my location on my profile"><Switch label="Show my location on my profile" checked={p.showLocation} onChange={(v) => setP('showLocation', v)} /></Row>
      <Row label="Show when I'm online"><Switch label="Show when I'm online" checked={p.showOnline} onChange={(v) => setP('showOnline', v)} /></Row>
    </Section>
  );
}

/** What the AI Community Guide may do with you (milestone 9b). "Who can tag me" and "Who can message me" apply too. */
function CommunityGuideSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  const g = settings.guide;
  const set = (key: keyof MemberSettings['guide']) => (v: boolean) => save((s) => ({ ...s, guide: { ...s.guide, [key]: v } }));
  return (
    <Section anchor="community-guide" title="Community guide" description="The Collective’s guide never sees your email address, payments or private messages, and it can’t change anything on your account.">
      <Row label="Let the guide mention me" hint="In welcome posts, nudges on questions and celebrations. “Who can tag me” still applies."><Switch label="Let the guide mention me" checked={g.mention} onChange={set('mention')} /></Row>
      <Row label="Let the guide introduce me" hint="To members who share a role or the city you show."><Switch label="Let the guide introduce me" checked={g.introduce} onChange={set('introduce')} /></Row>
      <Row label="Let the guide message me" hint="At most one message a week. “Who can message me” still applies."><Switch label="Let the guide message me" checked={g.message} onChange={set('message')} /></Row>
      <Row label="Let the guide email me" hint="A welcome, and a check-in if you’ve been away. At most one a week."><Switch label="Let the guide email me" checked={g.email} onChange={set('email')} /></Row>
    </Section>
  );
}

/**
 * Saves settings to the member's account through '@/core/api' (the database row on the live site,
 * the demo store in the preview). The theme is also kept in the browser, so the right theme shows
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
    setSettings(next);
    setErrors([]);
    setStatus('saving');
    keepInBrowser(member.id, (s) => ({ ...s, theme: next.theme }));
    queue.current = queue.current.then(async () => {
      const result = await saveMySettings(viewer, next);
      if (result.ok) {
        lastSaved.current = result.value;
        queryClient.setQueryData(['my-settings', account.id], result.value);
        setStatus('saved');
      } else {
        setErrors(result.errors);
        setSettings(lastSaved.current);
        keepInBrowser(member.id, (s) => ({ ...s, theme: lastSaved.current.theme }));
        setStatus('idle');
      }
    });
  };
  return { settings, save, status, errors };
}

function MemberSettingsView({ member, loaded, onDeleted }: { member: Member; loaded: MemberSettings; onDeleted: () => void }) {
  const { settings, save, status, errors } = useAccountSettings(member, loaded);
  return (
    <>
      <p role="status" className="-mt-2 min-h-5 text-sm text-muted">{status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved to your account.' : ''}</p>
      <ErrorList errors={errors} title="That change didn't save:" />
      <AppearanceSection settings={settings} save={save} />
      <MembershipSection memberId={member.id} />
      <HandleSection key={member.id} memberId={member.id} handle={member.handle} changedAt={member.handleChangedAt} />
      <NotificationsSection settings={settings} save={save} />
      <PrivacySection settings={settings} save={save} />
      <CommunityGuideSection settings={settings} save={save} />
      <SignInSection />
      <DataSection member={member} onDeleted={onDeleted} />
    </>
  );
}

/** Personal settings: appearance, membership, handle, notifications, privacy, sign-in and your data. */
export function SettingsPage() {
  const { viewer, account } = useViewer();
  const member = viewer.member;
  const queryClient = useQueryClient();
  const byMember = useSettingsStore((s) => s.byMember);
  const update = useSettingsStore((s) => s.update);
  const [deleted, setDeleted] = useState(false);
  const { data: loaded } = useQuery({ queryKey: ['my-settings', account.id], queryFn: () => getMySettings(viewer), enabled: Boolean(member) });

  if (deleted) {
    return (
      <EmptyState page title="Your account is deleted" action={<ButtonLink to="/">Go to the home page</ButtonLink>}>
        Your profile, posts and comments are gone. Thanks for being part of the Collective.
      </EmptyState>
    );
  }

  // Visitors: only the theme, kept in this browser.
  const key = settingsKey(member?.id);

  return (
    <div>
      <PageHeader eyebrow="Your account" title="Settings" actions={BACKEND === 'mock' ? <MockBadge>Preview: saved in this browser</MockBadge> : undefined}>
        Changes save to your account as you make them.
      </PageHeader>
      <div className="flex max-w-3xl flex-col gap-6">
        {member ? (
          loaded ? (
            <MemberSettingsView key={member.id} member={member} loaded={loaded} onDeleted={() => { setDeleted(true); void queryClient.invalidateQueries(); }} />
          ) : (
            <div role="status" aria-label="Loading your settings"><Skeleton className="h-64" /></div>
          )
        ) : (
          <>
            <AppearanceSection settings={settingsFor(byMember, key)} save={(patch) => update(key, patch)} />
            <EmptyState title="Join to manage your account" action={<div className="flex flex-wrap justify-center gap-3"><ButtonLink to="/join">Join the Collective</ButtonLink><ButtonLink to="/sign-in" variant="secondary">Sign in</ButtonLink></div>}>
              Notifications, privacy, your handle and your membership live here once you have a profile.
            </EmptyState>
          </>
        )}
      </div>
    </div>
  );
}
