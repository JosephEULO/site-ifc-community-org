import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { chatWithGuide, GUIDE_CHAT_NOTES, GUIDE_CHAT_PERSON, guideProfile } from '@/core/guide';
import { conversationWith } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { AiBadge, Avatar, Button, ButtonLink, Card, EmptyState, Skeleton } from '@/design-system';
import { Errors, inputClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';

/**
 * An AI guide's page (Joey, 2026-11-13): for members only, clearly an AI. Its name, picture, bio, where it's active and
 * its recent posts, and a Chat button that starts a conversation in Messages.
 */
export function GuideProfilePage() {
  const { handle = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: g, isLoading } = useQuery({ queryKey: ['guide-profile', handle, account.id, version], queryFn: () => guideProfile(viewer, handle), enabled: Boolean(viewer.member) });
  const [chatting, setChatting] = useState(false);
  if (!viewer.member) return <EmptyState page title="Members only" action={<ButtonLink to="/sign-in" variant="secondary">Sign in</ButtonLink>}>Sign in to see this page.</EmptyState>;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!g) return <EmptyState page title="Guide not found" action={<ButtonLink to="/" variant="secondary">Back home</ButtonLink>} />;
  const member = { displayName: g.displayName, avatar: g.avatar ?? { from: '#3a2f5c', to: '#0b0b0d', alt: g.displayName } };
  return (
    <div className="flex flex-col gap-8">
      <Card className="flex flex-col gap-5 p-6 sm:flex-row sm:items-start sm:p-8">
        <Avatar member={member} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl sm:text-4xl">{g.displayName}{g.aiTagOn !== false && <AiBadge className="text-xs" />}</h1>
          <p className="text-sm text-muted">@{g.handle}</p>
          {g.aiTagOn !== false
            ? <p className="mt-3 inline-block border border-projector/40 bg-projector-soft px-3 py-1.5 text-sm text-projector">This is an AI guide, not a person. It has no powers and can’t see private Spaces or other people’s messages.</p>
            : <p className="mt-2 text-sm text-muted">Community guide powered by AI</p>}
          {g.bio && <p className="mt-4 max-w-2xl">{g.bio}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {g.chatOpen
              ? <Button type="button" onClick={() => setChatting(true)}>Chat</Button>
              : <p className="text-sm text-muted">{GUIDE_CHAT_NOTES.off} {GUIDE_CHAT_PERSON}</p>}
          </div>
          {chatting && <StartChat guideId={g.profileId} name={g.displayName} aiTag={g.aiTagOn !== false} />}
        </div>
      </Card>
      <section aria-labelledby="guide-spaces" className="flex flex-col gap-3">
        <h2 id="guide-spaces" className="font-display text-2xl">Where it’s active</h2>
        {g.spaces.length ? (
          <ul className="flex flex-wrap gap-2">{g.spaces.map((s) => <li key={s.id}><Link to={`/spaces/${s.slug}`} className="inline-block border border-line px-3 py-1.5 text-sm hover:border-tungsten hover:text-tungsten">{s.name}</Link></li>)}</ul>
        ) : <p className="text-sm text-muted">Nowhere you can see right now.</p>}
      </section>
      <section aria-labelledby="guide-posts" className="flex flex-col gap-3">
        <h2 id="guide-posts" className="font-display text-2xl">Recent posts</h2>
        {g.recentPosts.length ? (
          <ul className="flex flex-col gap-3">
            {g.recentPosts.map((p) => (
              <li key={p.id}><Card className="p-4 text-sm"><p className="text-xs text-muted">In <Link to={`/spaces/${p.space.slug}`} className="hover:text-tungsten">{p.space.name}</Link> · {timeAgo(p.createdAt)}</p><p className="mt-1"><Link to={`/posts/${p.id}`} className="hover:text-tungsten">{p.body}</Link></p></Card></li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No posts yet.</p>}
      </section>
    </div>
  );
}

/** The first message to a guide; then the conversation opens in Messages. */
function StartChat({ guideId, name, aiTag }: { guideId: string; name: string; aiTag: boolean }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fieldId = useId();
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const { data: existing } = useQuery({ queryKey: ['conversation-with', guideId, viewer.member?.id], queryFn: () => conversationWith(viewer, guideId) });
  const send = useAdminMutation(() => chatWithGuide(viewer, guideId, text), (r) => {
    if (r.status === 'sent' && r.conversationId) { void qc.invalidateQueries({ queryKey: ['conversations'] }); navigate(`/messages/${r.conversationId}`); }
    else if (r.status !== 'sent') setNote(`${GUIDE_CHAT_NOTES[r.status]} ${GUIDE_CHAT_PERSON}`);
  });
  if (existing) return <p className="mt-4 text-sm"><Link to={`/messages/${existing}`} className="text-tungsten underline-offset-4 hover:underline">Open your chat with {name}</Link></p>;
  return (
    <form className="mt-4 flex max-w-xl flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.run(undefined); }}>
      <label htmlFor={fieldId} className="text-sm font-medium">Your first message to {name}</label>
      <textarea id={fieldId} rows={2} maxLength={2000} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about the site, a Space or where to start. Never share passwords or card numbers." />
      <p className="text-xs text-muted">{aiTag ? 'An AI writes the replies. ' : ''}You can always reach a person through <Link to="/help" className="text-tungsten underline-offset-4 hover:underline">Help</Link>.</p>
      <Errors errors={send.errors} />
      {note && <p role="status" className="text-sm text-muted">{note}</p>}
      <div><Button type="submit" disabled={send.pending || !text.trim()}>Send</Button></div>
    </form>
  );
}
