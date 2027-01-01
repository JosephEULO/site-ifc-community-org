import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { chatWithGuide, GUIDE_CHAT_NOTES, guideChatPerson, guideProfile } from '@/core/guide';
import { conversationWith } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { AiBadge, Avatar, Button, ButtonLink, Card, EmptyState, Skeleton } from '@/design-system';
import { Errors, inputClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { Trans, useT } from '@/core/i18n';

/**
 * An AI guide's page (Joey, 2026-11-13): for members only, clearly an AI. Its name, picture, bio, where it's active and
 * its recent posts, and a Chat button that starts a conversation in Messages.
 */
export function GuideProfilePage() {
  const { t } = useT('profiles');
  const { handle = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: g, isLoading } = useQuery({ queryKey: ['guide-profile', handle, account.id, version], queryFn: () => guideProfile(viewer, handle), enabled: Boolean(viewer.member) });
  const [chatting, setChatting] = useState(false);
  if (!viewer.member) return <EmptyState page title={t('GuideProfilePage.membersOnly')} action={<ButtonLink to="/sign-in" variant="secondary">{t('signIn')}</ButtonLink>}>{t('GuideProfilePage.signInToSee')}</EmptyState>;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!g) return <EmptyState page title={t('GuideProfilePage.notFound')} action={<ButtonLink to="/" variant="secondary">{t('GuideProfilePage.backHome')}</ButtonLink>} />;
  const member = { displayName: g.displayName, avatar: g.avatar ?? { from: '#3a2f5c', to: '#0b0b0d', alt: g.displayName } };
  return (
    <div className="flex flex-col gap-8">
      <Card className="flex flex-col gap-5 p-6 sm:flex-row sm:items-start sm:p-8">
        <Avatar member={member} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl sm:text-4xl">{g.displayName}{g.aiTagOn !== false && <AiBadge className="text-xs" />}</h1>
          <p className="text-sm text-muted"><bdi dir="ltr">@{g.handle}</bdi></p>
          {g.aiTagOn !== false
            ? <p className="mt-3 inline-block border border-projector/40 bg-projector-soft px-3 py-1.5 text-sm text-projector">{t('GuideProfilePage.aiNote')}</p>
            : <p className="mt-2 text-sm text-muted">{t('GuideProfilePage.poweredByAi')}</p>}
          {g.bio && <p dir="auto" className="mt-4 max-w-2xl">{g.bio}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {g.chatOpen
              ? <Button type="button" onClick={() => setChatting(true)}>{t('GuideProfilePage.chat')}</Button>
              : <p className="text-sm text-muted">{GUIDE_CHAT_NOTES.off} {guideChatPerson()}</p>}
          </div>
          {chatting && <StartChat guideId={g.profileId} name={g.displayName} aiTag={g.aiTagOn !== false} />}
        </div>
      </Card>
      <section aria-labelledby="guide-spaces" className="flex flex-col gap-3">
        <h2 id="guide-spaces" className="font-display text-2xl">{t('GuideProfilePage.whereActive')}</h2>
        {g.spaces.length ? (
          <ul className="flex flex-wrap gap-2">{g.spaces.map((s) => <li key={s.id}><Link to={`/spaces/${s.slug}`} className="inline-block border border-line px-3 py-1.5 text-sm hover:border-tungsten hover:text-tungsten">{s.name}</Link></li>)}</ul>
        ) : <p className="text-sm text-muted">{t('GuideProfilePage.nowhere')}</p>}
      </section>
      <section aria-labelledby="guide-posts" className="flex flex-col gap-3">
        <h2 id="guide-posts" className="font-display text-2xl">{t('ProfileSections.names.posts')}</h2>
        {g.recentPosts.length ? (
          <ul className="flex flex-col gap-3">
            {g.recentPosts.map((p) => (
              <li key={p.id}><Card className="p-4 text-sm"><p className="text-xs text-muted"><Trans t={t} i18nKey="GuideProfilePage.inSpace" values={{ space: p.space.name, time: timeAgo(p.createdAt) }} components={{ a: <Link to={`/spaces/${p.space.slug}`} className="hover:text-tungsten" /> }} /></p><p className="mt-1"><Link to={`/posts/${p.id}`} className="hover:text-tungsten">{p.body}</Link></p></Card></li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">{t('GuideProfilePage.noPosts')}</p>}
      </section>
    </div>
  );
}

/** The first message to a guide; then the conversation opens in Messages. */
function StartChat({ guideId, name, aiTag }: { guideId: string; name: string; aiTag: boolean }) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fieldId = useId();
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const { data: existing } = useQuery({ queryKey: ['conversation-with', guideId, viewer.member?.id], queryFn: () => conversationWith(viewer, guideId) });
  const send = useAdminMutation(() => chatWithGuide(viewer, guideId, text), (r) => {
    if (r.status === 'sent' && r.conversationId) { void qc.invalidateQueries({ queryKey: ['conversations'] }); navigate(`/messages/${r.conversationId}`); }
    else if (r.status !== 'sent') setNote(`${GUIDE_CHAT_NOTES[r.status]} ${guideChatPerson()}`);
  });
  if (existing) return <p className="mt-4 text-sm"><Link to={`/messages/${existing}`} className="text-tungsten underline-offset-4 hover:underline">{t('StartChat.openChat', { name })}</Link></p>;
  return (
    <form className="mt-4 flex max-w-xl flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.run(undefined); }}>
      <label htmlFor={fieldId} className="text-sm font-medium">{t('StartChat.firstMessage', { name })}</label>
      <textarea id={fieldId} rows={2} maxLength={2000} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('StartChat.placeholder')} />
      <p className="text-xs text-muted">{aiTag ? `${t('StartChat.aiWrites')} ` : ''}<Trans t={t} i18nKey="StartChat.reachPerson" components={{ a: <Link to="/help" className="text-tungsten underline-offset-4 hover:underline" /> }} /></p>
      <Errors errors={send.errors} />
      {note && <p role="status" className="text-sm text-muted">{note}</p>}
      <div><Button type="submit" disabled={send.pending || !text.trim()}>{t('common:send')}</Button></div>
    </form>
  );
}
