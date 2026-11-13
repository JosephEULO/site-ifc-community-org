import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import {
  askForPerson, closeSupportChat, DEMO_HELPER_LABEL, getSupportChat, handBackToHelper, OPERATIONS_ARE_DEMO, sendSupportMessage, type SupportChatWithMessages,
} from '@/core/operations';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { Button, MockBadge, Pill, Skeleton } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

const time = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** One Support chat: the member's view, or the support team's (who can reply and hand back to the helper). */
/** compact: the messenger window's layout, with the messages scrolling and the composer pinned at the bottom. */
export function SupportChatView({ chatId, helperName = 'Support helper', compact = false }: { chatId: string; helperName?: string; compact?: boolean }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const composerId = useId();
  const { data: chat, isLoading } = useQuery({ queryKey: ['support-chat', chatId, version], queryFn: () => getSupportChat(viewer, chatId) });
  const [text, setText] = useState('');
  const send = useAdminMutation((body: string) => sendSupportMessage(viewer, chatId, body), () => setText(''));
  const person = useAdminMutation(() => askForPerson(viewer, chatId));
  const handBack = useAdminMutation(() => handBackToHelper(viewer, chatId));
  const close = useAdminMutation(() => closeSupportChat(viewer, chatId));
  const scrollRef = useRef<HTMLOListElement>(null);
  const count = chat?.messages.length ?? 0;
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [count]);
  const submit = () => { if (text.trim() && !send.pending) send.run(text); };
  if (isLoading) return <Skeleton className="h-48" />;
  if (!chat) return <p className="text-sm text-muted">This chat can’t be found.</p>;
  const mine = chat.memberId === viewer.member?.id;
  const staff = !mine && canModerate(viewer);

  return (
    <div className={clsx('flex flex-col', compact ? 'h-full' : 'gap-4')}>
      <div className={clsx('flex flex-wrap items-center justify-between gap-2', compact && 'border-b border-line px-4 py-2')}>
        <div>
          <p className="font-medium">{chat.subject || 'Support chat'}</p>
          <p className="text-xs text-muted">
            {staff ? `${chat.memberName} · ` : ''}{chat.status === 'closed' ? 'Closed' : chat.wantsPerson ? 'Waiting for a person' : chat.helperPaused ? 'With the support team' : `${helperName} is answering`}
          </p>
        </div>
        {OPERATIONS_ARE_DEMO && <MockBadge>{DEMO_HELPER_LABEL}</MockBadge>}
      </div>
      <ol ref={scrollRef} aria-label="Messages" className={clsx('flex flex-col gap-3', compact && 'min-h-0 flex-1 overflow-y-auto px-4 py-3')} aria-live="polite">
        {chat.messages.map((m) => (
          <li key={m.id} className={clsx('max-w-[85%] border p-3 text-sm', m.kind === 'member' ? 'self-end border-tungsten/30 bg-tungsten-soft' : 'self-start border-line bg-surface-2')}>
            <p className="mb-1 flex items-center gap-2 text-xs text-muted">
              {m.kind === 'helper' ? <><span>{helperName}</span><Pill tone="lab">AI</Pill></> : m.kind === 'staff' ? <span>{m.authorName ?? 'Support team'} · Support team</span> : <span>{mine ? 'You' : m.authorName ?? chat.memberName}</span>}
              <span aria-hidden>·</span><time dateTime={m.createdAt}>{time(m.createdAt)}</time>
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      <Errors errors={[...send.errors, ...person.errors, ...handBack.errors, ...close.errors]} />
      {(mine || staff) && (
        <form className={clsx('flex flex-col gap-2', compact && 'border-t border-line p-3')} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label htmlFor={composerId} className="sr-only">{staff ? 'Reply as the support team' : 'Your message'}</label>
          <textarea id={composerId} className={clsx(inputClass, compact && 'resize-none')} rows={compact ? 2 : 3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={compact ? (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } } : undefined}
            placeholder={staff ? 'Reply as the support team. The helper steps back once you write.' : 'Write a message. Never share passwords or card numbers.'} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className={compact ? 'px-4 py-2' : undefined} disabled={send.pending || !text.trim()}>{staff ? 'Reply' : 'Send'}</Button>
            {mine && !chat.wantsPerson && chat.status === 'open' && <Button type="button" variant="secondary" className={compact ? 'px-3 py-2' : undefined} onClick={() => person.run(undefined)} disabled={person.pending}>Ask for a person</Button>}
            {staff && chat.helperPaused && <Button type="button" variant="secondary" onClick={() => handBack.run(undefined)} disabled={handBack.pending}>Hand back to the helper</Button>}
            {chat.status === 'open' && <Button type="button" variant="ghost" className={compact ? 'px-3 py-2' : undefined} onClick={() => close.run(undefined)} disabled={close.pending}>Close chat</Button>}
          </div>
        </form>
      )}
    </div>
  );
}

export type { SupportChatWithMessages };
