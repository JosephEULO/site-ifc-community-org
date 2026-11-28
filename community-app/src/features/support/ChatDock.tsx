import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { create } from 'zustand';
import { messageAccess, unreadMessageCount } from '@/core/collab';
import { getHelpPage, listMySupportChats, startSupportChat } from '@/core/operations';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, useT } from '@/core/i18n';
import { Button, Icon } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { LoungeChat } from '../collab/LoungeChat';
import { ConversationList, ConversationView } from '../collab/MessagesPage';
import { NewMessageButton } from '../collab/MessageButton';
import { SupportChatView } from './SupportChatView';

export type DockTab = 'lounge' | 'messages' | 'support';
/** The window's tabs; their names are in support.json under ChatDock.tabs. */
const TABS: { id: DockTab }[] = [{ id: 'lounge' }, { id: 'messages' }, { id: 'support' }];

/** Whether the chat window is open, which tab it shows, and which support chat or conversation is open in it. */
interface DockState {
  open: boolean;
  tab: DockTab;
  chatId: string | null;
  conversationId: string | null;
  openDock: (chatId?: string | null) => void;
  openTab: (tab: DockTab) => void;
  openConversation: (id: string | null) => void;
  showList: () => void;
  close: () => void;
}
export const useChatDock = create<DockState>((set) => ({
  open: false,
  tab: 'lounge',
  chatId: null,
  conversationId: null,
  openDock: (chatId) => set(chatId === undefined ? { open: true } : { open: true, tab: 'support', chatId }),
  openTab: (tab) => set({ open: true, tab }),
  openConversation: (id) => set({ open: true, tab: 'messages', conversationId: id }),
  showList: () => set((s) => (s.tab === 'messages' ? { conversationId: null } : { chatId: null })),
  close: () => set({ open: false }),
}));

/**
 * The chat dock: a round button in the corner of every page that opens a small chat window, like
 * Facebook's, with three tabs. The Lounge is one room for the whole community; Messages holds direct
 * messages; Support is the AI helper (labelled AI) or a person from the team. It stays open as members
 * move between pages. Visitors who aren't signed in don't get it.
 */
export function ChatDock() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const { open, tab, chatId, conversationId, openDock, openTab, openConversation, showList, close } = useChatDock();
  const version = useSession((s) => s.storeVersion);
  const titleId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { data: help } = useQuery({ queryKey: ['help-page', version], queryFn: getHelpPage, enabled: !!viewer.member });

  // A different account (or signing out) starts with the window closed and no chat chosen.
  const memberId = viewer.member?.id ?? null;
  useEffect(() => { useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null }); }, [memberId]);
  const dms = messageAccess(viewer).canUse;
  const { data: unread = 0 } = useQuery({ queryKey: ['unread-messages', memberId, version], queryFn: () => unreadMessageCount(viewer), enabled: dms, refetchInterval: 30_000 });
  // The Lounge chat switch hides the Lounge tab (code check H6); Support is always there.
  const loungeOn = isModuleOn('lounge_chat');
  const findMembers = dms && isModuleOn('message_member_search');
  const tabs = TABS.filter((tb) => (tb.id !== 'messages' || dms) && (tb.id !== 'lounge' || loungeOn));
  const current = tabs.some((tb) => tb.id === tab) ? tab : tabs[0]?.id ?? 'support';
  const inside = current === 'support' ? chatId : current === 'messages' ? conversationId : null;

  // Opening moves focus into the window; closing gives it back to the button.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('textarea, button[data-autofocus]')?.focus());
    if (!open && wasOpen.current) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (!viewer.member) return null;
  const helperName = help?.helperName ?? t('SupportChats.defaultHelper');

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
            <div className="flex items-center gap-2 border-b border-line bg-ink px-3 py-2.5">
              {inside && (
                <button type="button" onClick={showList} aria-label={current === 'messages' ? t('ChatDock.allConversations') : t('ChatDock.allChats')} className="p-1 text-muted hover:text-tungsten">
                  <Icon name="chevron" className="size-4 rotate-90" />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p id={titleId} className="font-display text-lg leading-tight break-words">{t(`ChatDock.tabs.${current}`)}</p>
                <p className="break-words text-[11px] text-muted">
                  {current === 'lounge' ? t('ChatDock.loungeSub') : current === 'messages' ? t('ChatDock.messagesSub') : help?.helperOn ? t('ChatDock.helperSub', { name: helperName }) : t('ChatDock.personSub')}
                </p>
              </div>
              <button type="button" onClick={close} aria-label={t('ChatDock.minimise')} className="p-1.5 text-muted hover:text-tungsten">
                <span aria-hidden className="block h-0.5 w-3.5 bg-current" />
              </button>
            </div>
            <div role="tablist" aria-label={t('Inbox.chats')} className="flex border-b border-line">
              {tabs.map((tb) => (
                <button key={tb.id} type="button" role="tab" id={`dock-tab-${tb.id}`} aria-selected={current === tb.id} aria-controls="dock-panel" onClick={() => openTab(tb.id)}
                  className={clsx('min-w-0 flex-1 break-words px-2 py-2 text-xs font-semibold uppercase tracking-[0.12em] transition', current === tb.id ? 'border-b-2 border-tungsten text-text' : 'text-muted hover:text-text')}>
                  {t(`ChatDock.tabs.${tb.id}`)}{tb.id === 'messages' && unread > 0 && <span className="ms-1 rounded-full bg-tungsten px-1.5 text-[10px] text-ink">{unread}{' '}<span className="sr-only">{t('ChatDock.unread')}</span></span>}
                </button>
              ))}
            </div>
            <div id="dock-panel" role="tabpanel" aria-labelledby={`dock-tab-${current}`} className="min-h-0 flex-1">
              {current === 'lounge' && <LoungeChat />}
              {current === 'messages' && (conversationId
                ? <ConversationView key={conversationId} id={conversationId} compact onBack={() => openConversation(null)} />
                : (
                  <div className="flex h-full flex-col">
                    {/* New message right in the window (message_member_search, Joey 2026-11-27: "Alow everyon to send a message from here"). */}
                    {findMembers && (
                      <div className="border-b border-line px-3 py-2.5">
                        <NewMessageButton variant="secondary" className="w-full px-3 py-2 text-xs" onOpen={(id) => openConversation(id)} />
                      </div>
                    )}
                    <div className="min-h-0 flex-1 overflow-y-auto"><ConversationList compact onOpen={(id) => openConversation(id)} /></div>
                  </div>
                ))}
              {current === 'support' && (chatId
                ? <SupportChatView key={chatId} chatId={chatId} helperName={helperName} compact />
                : <ChatList onOpen={(id) => openDock(id)} />)}
            </div>
          </m.div>
        )}
      </AnimatePresence>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? close() : openDock())}
        aria-expanded={open}
        aria-label={open ? t('ChatDock.minimiseChats') : unread > 0 ? t('ChatDock.openChatsUnread', { count: unread }) : t('ChatDock.openChats')}
        className="relative flex size-14 items-center justify-center rounded-full bg-tungsten text-ink shadow-lg shadow-black/40 transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten"
      >
        <Icon name={open ? 'chevron' : 'messages'} className="size-6" />
        {!open && unread > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full border-2 border-ink bg-text text-[10px] font-bold text-ink">{unread > 9 ? '9+' : unread}</span>}
      </button>
    </div>
  );
}

/** Inside the window: the member's chats, newest first, and a box to start a new one. */
function ChatList({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const fieldId = useId();
  const { data: chats } = useQuery({ queryKey: ['my-support-chats', viewer.member?.id, version], queryFn: () => listMySupportChats(viewer) });
  const [first, setFirst] = useState('');
  const start = useAdminMutation((body: string) => startSupportChat(viewer, body), (chat) => { setFirst(''); onOpen(chat.id); });
  const send = () => { if (first.trim() && !start.pending) start.run(first); };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(chats ?? []).length > 0 ? (
          <ul aria-label={t('SupportChats.yourChats')} className="divide-y divide-line">
            {chats!.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c.id)} className="flex w-full flex-col gap-0.5 px-4 py-3 text-start text-sm hover:bg-surface-2">
                  <span className="flex flex-wrap items-center justify-between gap-x-2">
                    <span className="truncate font-medium">{c.subject || t('SupportChats.heading')}</span>
                    <span className={clsx('text-[11px]', c.status === 'closed' ? 'text-muted' : 'text-tungsten')}>{c.status === 'closed' ? t('SupportChatView.closed') : c.wantsPerson ? t('SupportChatView.waitingForPerson') : t('ChatList.open')}</span>
                  </span>
                  <span className="text-[11px] text-muted">{fmtDateTime(c.lastMessageAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-muted">{t('ChatList.empty')}</p>
        )}
      </div>
      <form className="flex flex-col gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label htmlFor={fieldId} className="text-xs font-medium text-muted">{t('ChatList.startNew')}</label>
        <textarea id={fieldId} className={clsx(inputClass, 'resize-none')} rows={2} maxLength={4000} value={first} onChange={(e) => setFirst(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder={t('ChatList.placeholder')} />
        <Errors errors={start.errors} />
        <Button type="submit" className="self-end px-4 py-2" disabled={start.pending || !first.trim()}>{t('common:send')}</Button>
      </form>
    </div>
  );
}
