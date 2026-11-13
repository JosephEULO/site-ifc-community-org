import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { create } from 'zustand';
import { getHelpPage, listMySupportChats, startSupportChat } from '@/core/operations';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Icon } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { SupportChatView } from './SupportChatView';

/** Whether the messenger window is open, and which chat it shows (null: the list and a new chat). */
interface DockState {
  open: boolean;
  chatId: string | null;
  openDock: (chatId?: string | null) => void;
  showList: () => void;
  close: () => void;
}
export const useChatDock = create<DockState>((set) => ({
  open: false,
  chatId: null,
  openDock: (chatId) => set((s) => ({ open: true, chatId: chatId === undefined ? s.chatId : chatId })),
  showList: () => set({ chatId: null }),
  close: () => set({ open: false }),
}));

/**
 * The Support messenger: a round button in the corner of every page that opens a small chat window,
 * like Facebook's. Members chat with the AI helper (labelled AI) or a person from the team; it stays
 * open as they move between pages. Visitors who aren't signed in don't get it.
 */
export function ChatDock() {
  const { viewer } = useViewer();
  const { open, chatId, openDock, showList, close } = useChatDock();
  const version = useSession((s) => s.storeVersion);
  const titleId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { data: help } = useQuery({ queryKey: ['help-page', version], queryFn: getHelpPage, enabled: !!viewer.member });

  // A different account (or signing out) starts with the window closed and no chat chosen.
  const memberId = viewer.member?.id ?? null;
  useEffect(() => { useChatDock.setState({ open: false, chatId: null }); }, [memberId]);

  // Opening moves focus into the window; closing gives it back to the button.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('textarea, button[data-autofocus]')?.focus());
    if (!open && wasOpen.current) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (!viewer.member) return null;
  const helperName = help?.helperName ?? 'Support helper';

  return (
    <div className="fixed bottom-20 right-3 z-40 flex flex-col items-end gap-3 sm:right-5 lg:bottom-5">
      <AnimatePresence>
        {open && (
          <m.div
            ref={panelRef}
            role="dialog"
            aria-modal="false"
            aria-labelledby={titleId}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-[min(34rem,calc(100dvh-9rem))] w-[min(23rem,calc(100vw-1.5rem))] origin-bottom-right flex-col overflow-hidden border border-line bg-surface shadow-2xl shadow-black/50"
          >
            <header className="flex items-center gap-2 border-b border-line bg-ink px-3 py-2.5">
              {chatId && (
                <button type="button" onClick={showList} aria-label="All your chats" className="p-1 text-muted hover:text-tungsten">
                  <Icon name="chevron" className="size-4 rotate-90" />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p id={titleId} className="font-display text-lg leading-tight">Support</p>
                <p className="truncate text-[11px] text-muted">{help?.helperOn ? `${helperName} (AI) answers first. A person can step in any time.` : 'A person from the team replies here.'}</p>
              </div>
              <button type="button" onClick={close} aria-label="Minimise the chat" className="p-1.5 text-muted hover:text-tungsten">
                <span aria-hidden className="block h-0.5 w-3.5 bg-current" />
              </button>
            </header>
            <div className="min-h-0 flex-1">
              {chatId
                ? <SupportChatView key={chatId} chatId={chatId} helperName={helperName} compact />
                : <ChatList onOpen={(id) => openDock(id)} />}
            </div>
          </m.div>
        )}
      </AnimatePresence>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? close() : openDock())}
        aria-expanded={open}
        aria-label={open ? 'Minimise the Support chat' : 'Open the Support chat'}
        className="flex size-14 items-center justify-center rounded-full bg-tungsten text-ink shadow-lg shadow-black/40 transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten"
      >
        <Icon name={open ? 'chevron' : 'messages'} className="size-6" />
      </button>
    </div>
  );
}

/** Inside the window: the member's chats, newest first, and a box to start a new one. */
function ChatList({ onOpen }: { onOpen: (id: string) => void }) {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const fieldId = useId();
  const { data: chats } = useQuery({ queryKey: ['my-support-chats', viewer.member?.id, version], queryFn: () => listMySupportChats(viewer) });
  const [first, setFirst] = useState('');
  const start = useAdminMutation((t: string) => startSupportChat(viewer, t), (chat) => { setFirst(''); onOpen(chat.id); });
  const send = () => { if (first.trim() && !start.pending) start.run(first); };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(chats ?? []).length > 0 ? (
          <ul aria-label="Your chats" className="divide-y divide-line">
            {chats!.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c.id)} className="flex w-full flex-col gap-0.5 px-4 py-3 text-left text-sm hover:bg-surface-2">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{c.subject || 'Support chat'}</span>
                    <span className={clsx('shrink-0 text-[11px]', c.status === 'closed' ? 'text-muted' : 'text-tungsten')}>{c.status === 'closed' ? 'Closed' : c.wantsPerson ? 'Waiting for a person' : 'Open'}</span>
                  </span>
                  <span className="text-[11px] text-muted">{new Date(c.lastMessageAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-muted">Ask about membership, billing, the Lab or the site. The answers come from our help page, and you can ask for a person any time.</p>
        )}
      </div>
      <form className="flex flex-col gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label htmlFor={fieldId} className="text-xs font-medium text-muted">Start a new chat</label>
        <textarea id={fieldId} className={clsx(inputClass, 'resize-none')} rows={2} maxLength={4000} value={first} onChange={(e) => setFirst(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="How can we help? Never share passwords or card numbers." />
        <Errors errors={start.errors} />
        <Button type="submit" className="self-end px-4 py-2" disabled={start.pending || !first.trim()}>Send</Button>
      </form>
    </div>
  );
}
