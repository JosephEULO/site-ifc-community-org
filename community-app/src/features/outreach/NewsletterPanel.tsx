import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import {
  BODY_MAX, cancelNewsletter, daysToSend, deleteNewsletterDraft, MAX_NEWSLETTER_CARDS, newsletterAdminCards, newsletterAdminStatus, newsletterCardChoices, newsletterSubscribers, newsletterVisitors, removeNewsletterSubscriber, setNewsletterCards, type NewsletterSubscriber, type NewsletterCard, OUTREACH_IS_DEMO, pushAdminStatus, removeNewsletterVisitor,
  saveNewsletterDraft, saveServiceSettings, sendNewsletter, sendNewsletterTest, serviceSettings, SUBJECT_MAX, type NewsletterIssue, type NewsletterStatus,
} from '@/core/outreach';
import { adminStore } from '@/core/api/adminStore';
import { Button, ButtonLink, Card, MockBadge, Notice, Pill, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { fmtDateTime, fmtNumber, Trans, useT } from '@/core/i18n';

const when = (iso: string | null) => (iso ? fmtDateTime(iso, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/**
 * Admin, Newsletter & push (Super Admin; Services builder, Joey 2026-11-16). Write the newsletter, send a test copy to
 * yourself, then send it to every member who hasn't turned it off in Settings (on by default, Joey 2026-11-16; never AI
 * accounts or demo people). Brevo's free plan sends 300 a day, so the site
 * sends at most the daily limit (280) and carries on the next day. Below: how phone and browser notifications are doing.
 */
export function NewsletterPanel() {
  const { t } = useT('outreach');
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
  const [picking, setPicking] = useState<string | null>(null);
  const { data: cards } = useQuery({ queryKey: ['newsletter-cards', version], queryFn: () => newsletterAdminCards(viewer) });
  const [cap, setCap] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const save = useAdminMutation((a: { id: string | null }) => saveNewsletterDraft(viewer, a.id, subject, body), () => { setEditing(null); setNote(t('NewsletterPanel.draftSaved')); });
  const act = useAdminMutation((a: { kind: 'test' | 'send' | 'stop' | 'delete'; id: string }) => {
    if (a.kind === 'test') return sendNewsletterTest(viewer, a.id);
    if (a.kind === 'send') return sendNewsletter(viewer, a.id);
    if (a.kind === 'stop') return cancelNewsletter(viewer, a.id);
    return deleteNewsletterDraft(viewer, a.id);
  }, () => setConfirming(null));
  const saveCap = useAdminMutation((n: number) => saveServiceSettings(viewer, { newsletterDailyCap: n }), () => { setCap(null); setNote(t('NewsletterPanel.capSaved')); });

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
          <div className="min-w-0">
            <h2 id={headingId} className="font-display text-3xl">{t('NewsletterPanel.title')}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">{t('NewsletterPanel.introAll')}</p>
          </div>
          {OUTREACH_IS_DEMO && <MockBadge>{t('NewsletterPanel.demo')}</MockBadge>}
        </div>
        {!s.keysSaved ? (
          <Notice>{t('NewsletterPanel.noKeys')}</Notice>
        ) : !s.moduleOn ? (
          <Notice>{t('NewsletterPanel.moduleOffNow')}</Notice>
        ) : null}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {([['members', fmtNumber(s.memberSubscribers)], ['visitors', fmtNumber(s.visitorSubscribers)], ['sentToday', t('NewsletterPanel.ofCap', { sent: fmtNumber(s.sentToday), cap: fmtNumber(s.dailyCap) })], ['waiting', fmtNumber(s.waiting)], ['dailyCap', fmtNumber(s.dailyCap)]] as const).map(([key, value]) => (
            <li key={key}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted break-words">{t(`NewsletterPanel.stats.${key}`)}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-3">
          {cap === null ? (
            <Button variant="secondary" onClick={() => setCap(String(settings?.newsletterDailyCap ?? s.dailyCap))}>{t('NewsletterPanel.changeCap')}</Button>
          ) : (
            <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); saveCap.run(Number(cap)); }}>
              <label className={labelClass}>{t('NewsletterPanel.capLabel')}
                <input className={`${inputClass} w-32`} inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^0-9]/g, ''))} />
              </label>
              <Button type="submit" disabled={saveCap.pending}>{t('common:save')}</Button>
              <Button type="button" variant="ghost" onClick={() => { setCap(null); saveCap.clearErrors(); }}>{t('common:cancel')}</Button>
            </form>
          )}
          <Button onClick={() => open('new')} disabled={editing !== null}>{t('NewsletterPanel.write')}</Button>
        </div>
        <Errors errors={saveCap.errors} />
        {note && <p role="status" className="text-sm text-muted">{note}</p>}
      </section>

      {editing !== null && (
        <Card as="section" className="flex flex-col gap-4 p-5">
          <h3 className="font-display text-2xl">{editing === 'new' ? t('NewsletterPanel.new') : t('NewsletterPanel.editDraft')}</h3>
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run({ id: editing === 'new' ? null : editing.id }); }}>
            <label className={labelClass}>{t('NewsletterPanel.subject')}
              <input className={inputClass} maxLength={SUBJECT_MAX} value={subject} onChange={(e) => setSubject(e.target.value.replace(/[\r\n]/g, ' '))} />
            </label>
            <label className={labelClass}>{t('NewsletterPanel.body')}
              <textarea className={`${inputClass} min-h-64 font-sans`} maxLength={BODY_MAX} value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            <p className="text-xs text-muted">{t('NewsletterPanel.bodyHint', { used: fmtNumber(body.length), max: fmtNumber(BODY_MAX) })}</p>
            <Errors errors={save.errors} />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={save.pending}>{t('NewsletterPanel.saveDraft')}</Button>
              <Button type="button" variant="ghost" onClick={() => { setEditing(null); save.clearErrors(); }}>{t('common:cancel')}</Button>
            </div>
          </form>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="font-display text-2xl">{t('NewsletterPanel.yours')}</h3>
        <Errors errors={act.errors} />
        {!s.issues.length ? <p className="text-sm text-muted">{t('NewsletterPanel.none')}</p> : (
          <ul className="flex flex-col gap-3">
            {s.issues.map((i) => (
              <li key={i.id}>
                <Card className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium break-words">{i.subject}</p>
                    <span className="label-caps text-muted">{t(`NewsletterPanel.status.${i.status}`)}</span>
                  </div>
                  <p className="text-xs text-muted">
                    {i.status === 'draft'
                      ? `${t('NewsletterPanel.savedAt', { when: when(i.updatedAt) })} ${i.testSent ? t('NewsletterPanel.testArrived') : i.testWaiting ? t('NewsletterPanel.testWaiting') : t('NewsletterPanel.testFirst')}`
                      : [
                          t('NewsletterPanel.sentTo', { sent: fmtNumber(i.sent), recipients: fmtNumber(i.recipients) }),
                          i.failed ? t('NewsletterPanel.failed', { count: i.failed }) : '',
                          i.status === 'sending' ? t('NewsletterPanel.daysLeft', { count: daysToSend(i.waiting, s.dailyCap), cap: fmtNumber(s.dailyCap) }) : '',
                          i.finishedAt ? t('NewsletterPanel.finished', { when: when(i.finishedAt) }) : '',
                        ].join('')}
                  </p>
                  {(cards?.[i.id]?.length ?? 0) > 0 && (
                    <p className="text-sm break-words"><span className="text-muted">{t('NewsletterPanel.cards')} </span>{cards![i.id]!.map((c) => c.title).join(' · ')}</p>
                  )}
                  {i.status === 'draft' && picking === i.id && (
                    <CardPicker issueId={i.id} chosen={cards?.[i.id] ?? []} onDone={() => setPicking(null)} />
                  )}
                  {i.status === 'draft' && picking !== i.id && (
                    confirming === i.id ? (
                      <div className="flex flex-wrap items-center gap-3 border border-tungsten/40 p-3 text-sm">
                        <span className="min-w-0 break-words">{`${t('NewsletterPanel.confirmPeople', { subject: i.subject, count: s.subscribers })} ${t('NewsletterPanel.confirmDays', { count: daysToSend(s.subscribers, s.dailyCap) })}`}</span>
                        <Button onClick={() => act.run({ kind: 'send', id: i.id })} disabled={act.pending}>{t('NewsletterPanel.yesSend')}</Button>
                        <Button variant="ghost" onClick={() => setConfirming(null)}>{t('common:cancel')}</Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" onClick={() => open(i)} disabled={editing !== null}>{t('common:edit')}</Button>
                        <Button variant="secondary" onClick={() => setPicking(i.id)}>{t('NewsletterPanel.postsAndEvents')}</Button>
                        <Button variant="secondary" onClick={() => { act.run({ kind: 'test', id: i.id }); setNote(t('NewsletterPanel.testOnWay')); }} disabled={!ready || act.pending}>{t('NewsletterPanel.sendTest')}</Button>
                        <Button onClick={() => setConfirming(i.id)} disabled={!ready || !s.subscribers || !i.testSent}>{t('NewsletterPanel.sendToPeople', { count: s.subscribers })}</Button>
                        <Button variant="ghost" onClick={() => act.run({ kind: 'delete', id: i.id })} disabled={act.pending}>{t('common:delete')}</Button>
                      </div>
                    )
                  )}
                  {i.status === 'sending' && (
                    <div><Button variant="secondary" onClick={() => act.run({ kind: 'stop', id: i.id })} disabled={act.pending}>{t('NewsletterPanel.stop')}</Button></div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <VisitorsSection status={s} />

      {adminStore.isModuleOn('newsletter_subscribers_view') && <SubscribersSection />}

      <section className="flex flex-col gap-3">
        <h3 className="font-display text-2xl">{t('NewsletterPanel.pushTitle')}</h3>
        <p className="max-w-2xl text-sm text-muted">{t('NewsletterPanel.pushIntro')}</p>
        {!push ? <Skeleton className="h-20" /> : (
          <>
            {!push.keysSaved ? <Notice>{t('NewsletterPanel.pushNoKeys')}</Notice>
              : !push.moduleOn ? <Notice>{t('NewsletterPanel.pushModuleOff')}</Notice> : null}
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {([['optedIn', fmtNumber(push.membersOptedIn)], ['sentToday', fmtNumber(push.sentToday)], ['failedToday', fmtNumber(push.failedToday)], ['waiting', fmtNumber(push.waiting)]] as const).map(([key, value]) => (
                <li key={key}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{t(`NewsletterPanel.pushStats.${key}`)}</p><p className="mt-1 font-display text-2xl tabular-nums">{value}</p></Card></li>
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
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const version = useSession((st) => st.storeVersion);
  const [search, setSearch] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const { data: visitors } = useQuery({ queryKey: ['newsletter-visitors', version, search], queryFn: () => newsletterVisitors(viewer, search) });
  const remove = useAdminMutation((id: string) => removeNewsletterVisitor(viewer, id), () => setRemoving(null));
  const searchId = useId();
  return (
    <section aria-labelledby={`${searchId}-h`} className="flex flex-col gap-3">
      <h3 id={`${searchId}-h`} className="font-display text-2xl">{t('VisitorsSection.title')}</h3>
      <p className="max-w-2xl text-sm text-muted">
        {status.signupOn ? t('VisitorsSection.open') : t('VisitorsSection.closed')}
        {status.visitorsWaiting > 0 && ` ${t('VisitorsSection.waiting', { count: status.visitorsWaiting })}`}
      </p>
      <ConfirmCap status={status} />
      <label className={`${labelClass} max-w-sm`} htmlFor={searchId}>{t('VisitorsSection.find')}
        <input id={searchId} className={inputClass} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <Errors errors={remove.errors} />
      {!visitors ? <Skeleton className="h-16" /> : !visitors.length ? <p className="text-sm text-muted">{search ? t('VisitorsSection.noMatch') : t('VisitorsSection.noneYet')}</p> : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {visitors.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="break-all">{v.email}</p>
                <p className="text-xs text-muted">{v.confirmedAt ? t('VisitorsSection.confirmed', { when: when(v.confirmedAt) }) : t('VisitorsSection.waitingSince', { when: when(v.consentedAt) })}</p>
              </div>
              {removing === v.id ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{t('VisitorsSection.removeAsk')}</span>
                  <Button variant="secondary" onClick={() => remove.run(v.id)} disabled={remove.pending}>{t('VisitorsSection.yesRemove')}</Button>
                  <Button variant="ghost" onClick={() => setRemoving(null)}>{t('common:cancel')}</Button>
                </div>
              ) : (
                <Button variant="ghost" onClick={() => setRemoving(v.id)} aria-label={t('VisitorsSection.removeLabel', { email: v.email })}>{t('common:remove')}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const STATUS_KEYS = new Set(['subscribed', 'unsubscribed', 'pending']);

/**
 * Everyone on the newsletter list (NEWS-002, switch newsletter_subscribers_view, starts off): the website's sign-ups
 * read live from the website's own list, plus the community's own. "Full sign-up" means the address also filled in the
 * join card, with a link to it. Remove takes the address off both lists, after a confirm.
 */
function SubscribersSection() {
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const version = useSession((st) => st.storeVersion);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [removing, setRemoving] = useState<NewsletterSubscriber | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['newsletter-subscribers', version, search, page], queryFn: () => newsletterSubscribers(viewer, search, page) });
  const remove = useAdminMutation((p: NewsletterSubscriber) => removeNewsletterSubscriber(viewer, p.source, p.id), () => setRemoving(null));
  const id = useId();
  const statusLabel = (st: string) => (STATUS_KEYS.has(st) ? t(`SubscribersSection.status.${st}`) : st);
  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-3">
      <h3 id={`${id}-h`} className="font-display text-2xl">{t('SubscribersSection.title')}</h3>
      <p className="max-w-2xl text-sm text-muted">{t('SubscribersSection.intro')}</p>
      {isLoading ? <Skeleton className="h-20" /> : !data ? <Notice>{t('SubscribersSection.cantLoad')}</Notice> : (
        <>
          {!data.websiteRead && <Notice>{t('SubscribersSection.noWebsite')}</Notice>}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" aria-label={t('SubscribersSection.totalsLabel')}>
            {(['total', 'fullSignup', 'newsletterOnly', 'last7Days', 'unsubscribed'] as const).map((key) => (
              <li key={key}><Card className="p-4"><p className="text-xs uppercase tracking-wider text-muted">{t(`SubscribersSection.totals.${key}`)}</p><p className="mt-1 font-display text-2xl tabular-nums">{fmtNumber(data.totals[key])}</p></Card></li>
            ))}
          </ul>
          <label className={`${labelClass} max-w-sm`} htmlFor={id}>{t('SubscribersSection.find')}
            <input id={id} className={inputClass} type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </label>
          <Errors errors={remove.errors} />
          {!data.rows.length ? <p className="text-sm text-muted">{search ? t('SubscribersSection.noMatch') : t('SubscribersSection.noneYet')}</p> : (
            <div className="overflow-x-auto border-y border-line">
              <table className="w-full text-start text-sm">
                <caption className="sr-only">{t('SubscribersSection.caption', { count: data.matched })}</caption>
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="py-2 pe-3 font-normal">{t('SubscribersSection.col.email')}</th>
                    <th scope="col" className="hidden py-2 pe-3 font-normal sm:table-cell">{t('SubscribersSection.col.joined')}</th>
                    <th scope="col" className="py-2 pe-3 font-normal">{t('SubscribersSection.col.kind')}</th>
                    <th scope="col" className="hidden py-2 pe-3 font-normal sm:table-cell">{t('SubscribersSection.col.status')}</th>
                    <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('SubscribersSection.col.actions')}</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.rows.map((p) => (
                    <tr key={p.key} className="align-middle">
                      <td className="py-3 pe-3">
                        <p className="break-all">{p.email}</p>
                        <p className="text-xs text-muted sm:hidden">{[when(p.joinedAt), statusLabel(p.status)].filter(Boolean).join(' · ')}</p>
                      </td>
                      <td className="hidden py-3 pe-3 text-muted tabular-nums sm:table-cell">{when(p.joinedAt)}</td>
                      <td className="py-3 pe-3"><Pill tone={p.origin === 'full_signup' ? 'lab' : 'neutral'}>{t(p.origin === 'full_signup' ? 'SubscribersSection.fullSignup' : 'SubscribersSection.newsletterOnly')}</Pill></td>
                      <td className="hidden py-3 pe-3 sm:table-cell">
                        <span className={p.status === 'unsubscribed' ? 'text-muted' : undefined}>{statusLabel(p.status)}</span>
                        {p.unsubscribedAt && <span className="block text-xs text-muted">{when(p.unsubscribedAt)}</span>}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap justify-end gap-2">
                          {p.cardId && <ButtonLink variant="secondary" size="sm" to={`/admin?tab=members&card=${encodeURIComponent(p.cardId)}`} aria-label={t('SubscribersSection.openCardLabel', { email: p.email })}>{t('SubscribersSection.openCard')}</ButtonLink>}
                          <Button variant="ghost" size="sm" onClick={() => { remove.clearErrors(); setRemoving(p); }} aria-label={t('SubscribersSection.removeLabel', { email: p.email })}>{t('common:remove')}</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {removing && (
            <div role="alertdialog" aria-labelledby={`${id}-ask`} className="flex flex-wrap items-center gap-3 border border-tungsten/40 p-3 text-sm">
              <span id={`${id}-ask`} className="min-w-0 break-words">{t('SubscribersSection.removeAsk', { email: removing.email })}</span>
              <Button variant="secondary" onClick={() => remove.run(removing)} disabled={remove.pending}>{t('SubscribersSection.yesRemove')}</Button>
              <Button variant="ghost" onClick={() => setRemoving(null)}>{t('common:cancel')}</Button>
            </div>
          )}
          {data.pages > 1 && (
            <nav className="flex items-center gap-3 text-sm" aria-label={t('SubscribersSection.pagesLabel')}>
              <Button variant="secondary" size="sm" onClick={() => setPage(data.page - 1)} disabled={data.page <= 1}>{t('SubscribersSection.prev')}</Button>
              <span className="tabular-nums">{t('SubscribersSection.pageOf', { page: fmtNumber(data.page), pages: fmtNumber(data.pages) })}</span>
              <Button variant="secondary" size="sm" onClick={() => setPage(data.page + 1)} disabled={data.page >= data.pages}>{t('SubscribersSection.next')}</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

/** Confirm emails for visitors' sign-ups have their own daily limit (file 56), apart from the newsletter's. */
function ConfirmCap({ status }: { status: NewsletterStatus }) {
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const [cap, setCap] = useState<string | null>(null);
  const save = useAdminMutation((n: number) => saveServiceSettings(viewer, { newsletterConfirmCap: n }), () => setCap(null));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm"><Trans t={t} i18nKey="ConfirmCap.today" values={{ sent: fmtNumber(status.confirmsToday), cap: fmtNumber(status.confirmCap) }} components={{ n: <span className="tabular-nums" /> }} /></p>
      {cap === null ? (
        <div><Button variant="secondary" onClick={() => setCap(String(status.confirmCap))}>{t('ConfirmCap.change')}</Button></div>
      ) : (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.run(Number(cap)); }}>
          <label className={labelClass}>{t('ConfirmCap.label')}
            <input className={`${inputClass} w-32`} inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
          <Button type="submit" disabled={save.pending}>{t('common:save')}</Button>
          <Button type="button" variant="ghost" onClick={() => { setCap(null); save.clearErrors(); }}>{t('common:cancel')}</Button>
        </form>
      )}
      <Errors errors={save.errors} />
    </div>
  );
}

/**
 * Pick up to 6 posts and upcoming events for a draft (file 57). Only public posts and public, approved events are
 * offered, because the newsletter also goes to people who aren't members. Each shows as a card with a Read or RSVP
 * button; changing them needs a new test copy.
 */
function CardPicker({ issueId, chosen, onDone }: { issueId: string; chosen: NewsletterCard[]; onDone: () => void }) {
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const { data: choices } = useQuery({ queryKey: ['newsletter-card-choices'], queryFn: () => newsletterCardChoices(viewer) });
  const [picked, setPicked] = useState<{ kind: 'post' | 'event'; id: string }[]>(chosen.map((c) => ({ kind: c.kind, id: c.id })));
  const save = useAdminMutation(() => setNewsletterCards(viewer, issueId, picked), onDone);
  const isOn = (id: string) => picked.some((p) => p.id === id);
  const toggle = (c: NewsletterCard) => setPicked((cur) => (cur.some((p) => p.id === c.id) ? cur.filter((p) => p.id !== c.id) : [...cur, { kind: c.kind, id: c.id }]));
  const full = picked.length >= MAX_NEWSLETTER_CARDS;
  const list = (label: string, items: NewsletterCard[], empty: string) => (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="label-caps mb-1 text-muted">{label}</legend>
      {!items.length ? <p className="text-sm text-muted">{empty}</p> : items.map((c) => (
        <label key={c.id} className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={isOn(c.id)} disabled={!isOn(c.id) && full} onChange={() => toggle(c)} />
          <span className="min-w-0">
            <span className="block break-words font-medium">{c.title}</span>
            <span className="block text-xs text-muted">{c.kind === 'event' ? `${when(c.date)}${c.where ? ` · ${c.where}` : ''}` : `${c.by ?? ''}${c.by ? ' · ' : ''}${when(c.date)}`}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
  return (
    <div className="flex flex-col gap-4 border border-line p-4" role="group" aria-label={t('CardPicker.group')}>
      <p className="text-sm text-muted">{t('CardPicker.intro', { max: MAX_NEWSLETTER_CARDS, count: picked.length })}</p>
      {!choices ? <Skeleton className="h-24" /> : (
        <div className="grid gap-6 md:grid-cols-2">
          {list(t('CardPicker.posts'), choices.posts, t('CardPicker.noPosts'))}
          {list(t('CardPicker.events'), choices.events, t('CardPicker.noEvents'))}
        </div>
      )}
      <Errors errors={save.errors} />
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => save.run(undefined)} disabled={save.pending || !choices}>{t('CardPicker.save')}</Button>
        <Button variant="ghost" onClick={onDone}>{t('common:cancel')}</Button>
      </div>
    </div>
  );
}
