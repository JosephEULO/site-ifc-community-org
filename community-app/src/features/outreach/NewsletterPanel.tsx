import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import {
  BODY_MAX, cancelNewsletter, daysToSend, deleteNewsletterDraft, newsletterAdminStatus, newsletterVisitors, OUTREACH_IS_DEMO, pushAdminStatus, removeNewsletterVisitor,
  saveNewsletterDraft, saveServiceSettings, sendNewsletter, sendNewsletterTest, serviceSettings, SUBJECT_MAX, type NewsletterIssue, type NewsletterStatus,
} from '@/core/outreach';
import { Button, Card, MockBadge, Notice, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const STATUS_LABEL: Record<NewsletterIssue['status'], string> = { draft: 'Draft', sending: 'Sending', sent: 'Sent', cancelled: 'Stopped' };
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/**
 * Admin, Newsletter & push (Super Admin; Services builder, Joey 2026-11-16). Write the newsletter, send a test copy to
 * yourself, then send it to every member who hasn't turned it off in Settings (on by default, Joey 2026-11-16; never AI
 * accounts or demo people). Brevo's free plan sends 300 a day, so the site
 * sends at most the daily limit (280) and carries on the next day. Below: how phone and browser notifications are doing.
 */
export function NewsletterPanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data: s, isLoading } = useQuery({ queryKey: ['newsletter-admin', version], queryFn: () => newsletterAdminStatus(viewer) });
  const { data: push } = useQuery({ queryKey: ['push-admin', version], queryFn: () => pushAdminStatus(viewer) });
  const { data: settings } = useQuery({ queryKey: ['service-settings', version], queryFn: () => serviceSettings(viewer) });
  const [editing, setEditing] = useState<NewsletterIssue | 'new' | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [cap, setCap] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const save = useAdminMutation((a: { id: string | null }) => saveNewsletterDraft(viewer, a.id, subject, body), () => { setEditing(null); setNote('Draft saved.'); });
  const act = useAdminMutation((a: { kind: 'test' | 'send' | 'stop' | 'delete'; id: string }) => {
    if (a.kind === 'test') return sendNewsletterTest(viewer, a.id);
    if (a.kind === 'send') return sendNewsletter(viewer, a.id);
    if (a.kind === 'stop') return cancelNewsletter(viewer, a.id);
    return deleteNewsletterDraft(viewer, a.id);
  }, () => setConfirming(null));
  const saveCap = useAdminMutation((n: number) => saveServiceSettings(viewer, { newsletterDailyCap: n }), () => { setCap(null); setNote('Daily limit saved.'); });

  if (isLoading || !s) return <Skeleton className="h-64" />;
  const ready = s.moduleOn && s.keysSaved;

  const open = (issue: NewsletterIssue | 'new') => {
    setEditing(issue); setNote('');
    setSubject(issue === 'new' ? '' : issue.subject);
    setBody(issue === 'new' ? '' : issue.body ?? '');
  };

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id={headingId} className="font-display text-3xl">Newsletter</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">Goes by email, through Brevo, to every member unless they turned it off in Settings, and to people who signed up on the site and confirmed their email. Never to AI accounts or demo people. Every email has a one-click unsubscribe link. The site’s own emails (sign-in, notifications) still go through Resend.</p>
          </div>
          {OUTREACH_IS_DEMO && <MockBadge>Preview: nothing is sent</MockBadge>}
        </div>
        {!s.keysSaved ? (
          <Notice>Save the Brevo API key, sender email and sender name in Admin, API keys, then switch the Newsletter on in Admin, Modules.</Notice>
        ) : !s.moduleOn ? (
          <Notice>The Brevo keys are saved. Switch the Newsletter on in Admin, Modules to send, and to show members the switch in Settings that turns it off.</Notice>
        ) : null}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {([['Members getting it', s.memberSubscribers], ['Others signed up', s.visitorSubscribers], ['Sent today', `${s.sentToday} of ${s.dailyCap}`], ['Waiting to send', s.waiting], ['Daily limit', s.dailyCap]] as const).map(([label, value]) => (
            <li key={label}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{label}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-3">
          {cap === null ? (
            <Button variant="secondary" onClick={() => setCap(String(settings?.newsletterDailyCap ?? s.dailyCap))}>Change the daily limit</Button>
          ) : (
            <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); saveCap.run(Number(cap)); }}>
              <label className={labelClass}>Emails a day (1 to 300)
                <input className={`${inputClass} w-32`} inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^0-9]/g, ''))} />
              </label>
              <Button type="submit" disabled={saveCap.pending}>Save</Button>
              <Button type="button" variant="ghost" onClick={() => { setCap(null); saveCap.clearErrors(); }}>Cancel</Button>
            </form>
          )}
          <Button onClick={() => open('new')} disabled={editing !== null}>Write a newsletter</Button>
        </div>
        <Errors errors={saveCap.errors} />
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
      </section>

      {editing !== null && (
        <Card as="section" className="flex flex-col gap-4 p-5">
          <h3 className="font-display text-2xl">{editing === 'new' ? 'New newsletter' : 'Edit the draft'}</h3>
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run({ id: editing === 'new' ? null : editing.id }); }}>
            <label className={labelClass}>Subject
              <input className={inputClass} maxLength={SUBJECT_MAX} value={subject} onChange={(e) => setSubject(e.target.value.replace(/[\r\n]/g, ' '))} />
            </label>
            <label className={labelClass}>The newsletter
              <textarea className={`${inputClass} min-h-64 font-sans`} maxLength={BODY_MAX} value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            <p className="text-xs text-muted">Plain text. Leave a blank line between paragraphs. Web addresses starting with https:// become links. {body.length.toLocaleString()} of {BODY_MAX.toLocaleString()} characters.</p>
            <Errors errors={save.errors} />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={save.pending}>Save draft</Button>
              <Button type="button" variant="ghost" onClick={() => { setEditing(null); save.clearErrors(); }}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="font-display text-2xl">Your newsletters</h3>
        <Errors errors={act.errors} />
        {!s.issues.length ? <p className="text-sm text-muted">Nothing written yet.</p> : (
          <ul className="flex flex-col gap-3">
            {s.issues.map((i) => (
              <li key={i.id}>
                <Card className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium break-words">{i.subject}</p>
                    <span className="label-caps text-muted">{STATUS_LABEL[i.status]}</span>
                  </div>
                  <p className="text-xs text-muted">
                    {i.status === 'draft' ? `Saved ${when(i.updatedAt)}. ${i.testSent ? 'Your test copy arrived, so it can be sent.' : i.testWaiting ? 'Your test copy is on its way; Send opens once it arrives.' : 'Send yourself a test copy first; Send opens once it arrives.'}` : `Sent to ${i.sent} of ${i.recipients}${i.failed ? `, ${i.failed} couldn’t be delivered` : ''}${i.status === 'sending' ? `. About ${daysToSend(i.waiting, s.dailyCap)} more ${daysToSend(i.waiting, s.dailyCap) === 1 ? 'day' : 'days'} at ${s.dailyCap} a day` : ''}${i.finishedAt ? `. Finished ${when(i.finishedAt)}` : ''}`}
                  </p>
                  {i.status === 'draft' && (
                    confirming === i.id ? (
                      <div className="flex flex-wrap items-center gap-3 border border-tungsten/40 p-3 text-sm">
                        <span>Send “{i.subject}” to {people(s.subscribers)}? It takes about {daysToSend(s.subscribers, s.dailyCap)} {daysToSend(s.subscribers, s.dailyCap) === 1 ? 'day' : 'days'}, and can’t be changed once it starts.</span>
                        <Button onClick={() => act.run({ kind: 'send', id: i.id })} disabled={act.pending}>Yes, send it</Button>
                        <Button variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" onClick={() => open(i)} disabled={editing !== null}>Edit</Button>
                        <Button variant="secondary" onClick={() => { act.run({ kind: 'test', id: i.id }); setNote('A test copy is on its way to your email.'); }} disabled={!ready || act.pending}>Send me a test</Button>
                        <Button onClick={() => setConfirming(i.id)} disabled={!ready || !s.subscribers || !i.testSent}>Send to {people(s.subscribers)}</Button>
                        <Button variant="ghost" onClick={() => act.run({ kind: 'delete', id: i.id })} disabled={act.pending}>Delete</Button>
                      </div>
                    )
                  )}
                  {i.status === 'sending' && (
                    <div><Button variant="secondary" onClick={() => act.run({ kind: 'stop', id: i.id })} disabled={act.pending}>Stop sending the rest</Button></div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <VisitorsSection status={s} />

      <section className="flex flex-col gap-3">
        <h3 className="font-display text-2xl">Phone and browser notifications</h3>
        <p className="max-w-2xl text-sm text-muted">Sent through OneSignal to members who turned them on in Settings and allowed them in their browser. Each one says who did what (“Maya replied to your post”), never the words of a post or message, and follows the member’s own notification choices and blocks.</p>
        {!push ? <Skeleton className="h-20" /> : (
          <>
            {!push.keysSaved ? <Notice>Save the OneSignal App ID and App API key in Admin, API keys, then switch Push notifications on in Admin, Modules.</Notice>
              : !push.moduleOn ? <Notice>The OneSignal keys are saved. Switch Push notifications on in Admin, Modules to offer it to members.</Notice> : null}
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {([['Members with it on', push.membersOptedIn], ['Sent in the last day', push.sentToday], ['Not delivered in the last day', push.failedToday], ['Waiting', push.waiting]] as const).map(([label, value]) => (
                <li key={label}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{label}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/**
 * People who signed up on the site without an account (file 56): how many, who, and a way to remove an address. Only
 * the email and the sign-up and confirm times are kept.
 */
function VisitorsSection({ status }: { status: NewsletterStatus }) {
  const { viewer } = useViewer();
  const version = useSession((st) => st.storeVersion);
  const [search, setSearch] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const { data: visitors } = useQuery({ queryKey: ['newsletter-visitors', version, search], queryFn: () => newsletterVisitors(viewer, search) });
  const remove = useAdminMutation((id: string) => removeNewsletterVisitor(viewer, id), () => setRemoving(null));
  const searchId = useId();
  return (
    <section aria-labelledby={`${searchId}-h`} className="flex flex-col gap-3">
      <h3 id={`${searchId}-h`} className="font-display text-2xl">People who signed up on the site</h3>
      <p className="max-w-2xl text-sm text-muted">
        {status.signupOn
          ? 'Visitors sign up with an email in the site footer or on the newsletter page, then confirm by email. Only confirmed addresses get the newsletter. '
          : 'Sign-up for visitors is closed: it opens while the Newsletter and Newsletter sign-up for visitors are both on in Admin, Modules. People already on the list still get it. '}
        {status.visitorsWaiting > 0 && `${people(status.visitorsWaiting)} haven’t confirmed yet; unconfirmed sign-ups go after 7 days.`}
      </p>
      <ConfirmCap status={status} />
      <label className={`${labelClass} max-w-sm`} htmlFor={searchId}>Find an address
        <input id={searchId} className={inputClass} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <Errors errors={remove.errors} />
      {!visitors ? <Skeleton className="h-16" /> : !visitors.length ? <p className="text-sm text-muted">{search ? 'No address matches.' : 'No one yet.'}</p> : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {visitors.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="break-all">{v.email}</p>
                <p className="text-xs text-muted">{v.confirmedAt ? `Confirmed ${when(v.confirmedAt)}` : `Waiting to confirm since ${when(v.consentedAt)}`}</p>
              </div>
              {removing === v.id ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>Remove this address?</span>
                  <Button variant="secondary" onClick={() => remove.run(v.id)} disabled={remove.pending}>Yes, remove</Button>
                  <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
                </div>
              ) : (
                <Button variant="ghost" onClick={() => setRemoving(v.id)} aria-label={`Remove ${v.email}`}>Remove</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Confirm emails for visitors' sign-ups have their own daily limit (file 56), apart from the newsletter's. */
function ConfirmCap({ status }: { status: NewsletterStatus }) {
  const { viewer } = useViewer();
  const [cap, setCap] = useState<string | null>(null);
  const save = useAdminMutation((n: number) => saveServiceSettings(viewer, { newsletterConfirmCap: n }), () => setCap(null));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">Confirm emails today: <span className="tabular-nums">{status.confirmsToday} of {status.confirmCap}</span>. When the limit is reached, sign-ups say to try again tomorrow. With the newsletter, never more than Brevo’s 300 a day.</p>
      {cap === null ? (
        <div><Button variant="secondary" onClick={() => setCap(String(status.confirmCap))}>Change the confirm emails’ limit</Button></div>
      ) : (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.run(Number(cap)); }}>
          <label className={labelClass}>Confirm emails a day (1 to 300)
            <input className={`${inputClass} w-32`} inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
          <Button type="submit" disabled={save.pending}>Save</Button>
          <Button type="button" variant="ghost" onClick={() => { setCap(null); save.clearErrors(); }}>Cancel</Button>
        </form>
      )}
      <Errors errors={save.errors} />
    </div>
  );
}
