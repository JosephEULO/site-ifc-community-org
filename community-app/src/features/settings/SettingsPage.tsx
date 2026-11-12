import { useId, useState } from 'react';
import clsx from 'clsx';
import { changeHandle } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { TIERS, tierFor } from '@/core/membership/tiers';
import { HANDLE_CHANGE_DAYS, nextHandleChange } from '@/core/profile/handles';
import { settingsFor, settingsKey, useSettingsStore, type Audience, type MemberSettings, type ThemeChoice } from '@/core/settings/settingsStore';
import { Button, ButtonLink, Card, EmptyState, Icon, MockBadge, PageHeader, Switch } from '@/design-system';

const selectClass = 'border border-line bg-surface-2 px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none';
const inputClass = 'w-full border border-line bg-surface-2 px-3 py-2.5 text-sm text-text placeholder:text-muted focus:border-tungsten focus:outline-none aria-[invalid=true]:border-danger';

function Section({ title, description, children, badge, anchor }: { title: string; description?: string; children: React.ReactNode; badge?: React.ReactNode; anchor?: string }) {
  const id = useId();
  return (
    <Card as="section" id={anchor} className="scroll-mt-24 p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="font-display text-2xl">{title}</h2>
        {badge}
      </div>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-5 flex flex-col gap-4">{children}</div>
    </Card>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const THEMES: { id: ThemeChoice; label: string; hint: string; icon: 'moon' | 'sun' | 'monitor' }[] = [
  { id: 'dark', label: 'Dark', hint: 'The Collective look', icon: 'moon' },
  { id: 'light', label: 'Light', hint: 'Off-white with darker gold', icon: 'sun' },
  { id: 'system', label: 'Match my device', hint: 'Follows your device setting', icon: 'monitor' },
];

function AppearanceSection({ settings, save }: { settings: MemberSettings; save: (patch: (s: MemberSettings) => MemberSettings) => void }) {
  return (
    <Section title="Appearance" description="Dark is the default. Your choice is remembered for this account.">
      <fieldset>
        <legend className="sr-only">Theme</legend>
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
    </Section>
  );
}

function MembershipSection({ memberId }: { memberId: string }) {
  const tier = tierFor(memberId);
  const index = TIERS.findIndex((t) => t.id === tier.id);
  const included = TIERS.slice(0, index + 1).flatMap((t) => t.unlocks);
  return (
    <Section anchor="membership" title="Membership" description="Your tier and what it includes. Each tier includes everything below it." badge={<MockBadge>Billing arrives in Phase 2</MockBadge>}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-display text-3xl text-tungsten">{tier.name}</p>
        <p className="text-sm text-muted">{tier.price}</p>
      </div>
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2" aria-label="Included in your tier">
        {included.map((item) => <li key={item} className="flex items-center gap-2"><span aria-hidden className="size-1.5 rounded-full bg-tungsten" />{item}</li>)}
      </ul>
      <p className="text-xs text-muted">Indie Film Lab is separate from every tier: Lab access always needs Joseph's approval. Tier changes are handled by billing or by an admin.</p>
    </Section>
  );
}

function HandleSection({ memberId, handle, changedAt }: { memberId: string; handle: string; changedAt?: string }) {
  const { viewer } = useViewer();
  const bumpStore = useSession((s) => s.bumpStore);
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
    bumpStore();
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
    <Section title="Notifications" description="Choose what you hear about." badge={<MockBadge>Delivery arrives in Phase 2</MockBadge>}>
      <Row label="Mentions" hint="When someone tags you in a post, comment, event or project."><Switch label="Mentions" checked={n.mentions} onChange={set('mentions')} /></Row>
      <Row label="Comments and replies" hint="On your posts and threads you joined."><Switch label="Comments and replies" checked={n.comments} onChange={set('comments')} /></Row>
      <Row label="Events and workshops" hint="Reminders for events you RSVP to."><Switch label="Events and workshops" checked={n.events} onChange={set('events')} /></Row>
      <Row label="New posts in my Spaces"><Switch label="New posts in my Spaces" checked={n.spaceActivity} onChange={set('spaceActivity')} /></Row>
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
      <Row label="Who can see my profile">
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
      <Row label="Show my location on my profile"><Switch label="Show my location on my profile" checked={p.showLocation} onChange={(v) => setP('showLocation', v)} /></Row>
    </Section>
  );
}

function AccountSection() {
  return (
    <Section title="Email, password and sign-in" description="How you sign in to the Collective." badge={<MockBadge>Real sign-in arrives in Phase 2</MockBadge>}>
      <Row label="Email address" hint="Changing it sends a confirmation to the new address."><Button type="button" variant="secondary" disabled>Change email</Button></Row>
      <Row label="Password"><Button type="button" variant="secondary" disabled>Change password</Button></Row>
      <Row label="Sign in with Google"><Button type="button" variant="secondary" disabled>Connect</Button></Row>
      <Row label="Sign in with Facebook"><Button type="button" variant="secondary" disabled>Connect</Button></Row>
      <p className="text-xs text-muted">This prototype uses demo accounts, so these buttons are placeholders.</p>
    </Section>
  );
}

/** Personal settings: appearance, membership, handle, notifications, privacy and sign-in. */
export function SettingsPage() {
  const { viewer } = useViewer();
  const member = viewer.member;
  const key = settingsKey(member?.id);
  const byMember = useSettingsStore((s) => s.byMember);
  const update = useSettingsStore((s) => s.update);
  const settings = settingsFor(byMember, key);
  const save = (patch: (s: MemberSettings) => MemberSettings) => update(key, patch);

  return (
    <div>
      <PageHeader eyebrow="Your account" title="Settings" actions={<MockBadge>Saved in this browser only</MockBadge>}>
        Changes save as you make them.
      </PageHeader>
      <div className="flex max-w-3xl flex-col gap-6">
        <AppearanceSection settings={settings} save={save} />
        {member ? (
          <>
            <MembershipSection memberId={member.id} />
            <HandleSection key={member.id} memberId={member.id} handle={member.handle} changedAt={member.handleChangedAt} />
            <NotificationsSection settings={settings} save={save} />
            <PrivacySection settings={settings} save={save} />
            <AccountSection />
          </>
        ) : (
          <EmptyState title="Join to manage your account" action={<ButtonLink to="/join">Join the Collective</ButtonLink>}>
            Notifications, privacy, your handle and your membership live here once you have a profile.
          </EmptyState>
        )}
      </div>
    </div>
  );
}
