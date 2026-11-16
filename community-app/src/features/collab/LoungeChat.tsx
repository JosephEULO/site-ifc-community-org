import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { hideLounge, listLounge, MESSAGE_LIMITS, postLounge } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { Avatar, Button, Skeleton, memberHref } from '@/design-system';
import { Errors, inputClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { ReportMessageDialog } from './shared';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** The Lounge: one community-wide chat room in the dock. Plain text only; members report, moderators hide. */
export function LoungeChat() {
  const { viewer } = useViewer();
  const me = viewer.member?.id;
  const version = useSession((s) => s.storeVersion);
  const fieldId = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const { data, isError } = useQuery({ queryKey: ['lounge', me, version], queryFn: () => listLounge(viewer), refetchInterval: 6_000 });
  const [text, setText] = useState('');
  const [reporting, setReporting] = useState<string | null>(null);
  const post = useAdminMutation((body: string) => postLounge(viewer, body), () => setText(''));
  const hide = useAdminMutation(({ id, hidden }: { id: string; hidden: boolean }) => hideLounge(viewer, id, hidden));
  const mod = canModerate(viewer);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [data?.length]);
  const go = () => { if (text.trim() && !post.pending) post.run(text); };
  if (isError) return <p className="p-4 text-sm text-muted">The Lounge isn’t part of your membership yet.</p>;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {!data ? <Skeleton className="h-24" /> : !data.length ? <p className="p-2 text-sm text-muted">It’s quiet in here. Say hello.</p> : (
          <ol aria-label="Lounge messages" className="space-y-3">
            {data.map((m) => (
              <li key={m.id} className={clsx('flex gap-2 text-sm', m.hidden && 'opacity-60')}>
                <Avatar member={m.author} size="sm" to={memberHref(m.author)} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    {m.author.handle ? <Link to={`/members/${m.author.handle}`} className="font-medium hover:text-tungsten">{m.author.displayName}</Link> : <span className="font-medium">{m.author.displayName}</span>}
                    <span className="text-[11px] text-muted">{time(m.createdAt)}</span>
                    {m.hidden && <span className="text-[11px] text-muted">Hidden</span>}
                  </p>
                  <p className="whitespace-pre-line break-words">{m.body}</p>
                  <div className="flex gap-3 text-[11px] text-muted">
                    {m.author.id !== me && <button type="button" className="hover:text-tungsten" onClick={() => setReporting(m.id)}>Report{' '}<span className="sr-only">message from {m.author.displayName}</span></button>}
                    {mod && <button type="button" className="hover:text-tungsten" onClick={() => hide.run({ id: m.id, hidden: !m.hidden })}>{m.hidden ? 'Restore' : 'Hide'}{' '}<span className="sr-only">message from {m.author.displayName}</span></button>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>
      <form className="flex flex-col gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <label htmlFor={fieldId} className="sr-only">Message the Lounge</label>
        <textarea id={fieldId} className={clsx(inputClass, 'resize-none')} rows={2} maxLength={MESSAGE_LIMITS.lounge} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }} placeholder="Say something to the community" />
        <Errors errors={[...post.errors, ...hide.errors]} />
        <Button type="submit" className="self-end px-4 py-2" disabled={post.pending || !text.trim()}>Send</Button>
      </form>
      {reporting && <ReportMessageDialog target={{ loungeMessageId: reporting }} onClose={() => setReporting(null)} />}
    </div>
  );
}
