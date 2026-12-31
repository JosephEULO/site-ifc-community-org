import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useId, useRef, useState, type ComponentProps } from 'react';
import { Link } from 'react-router';
import { create } from 'zustand';
import { messageAccess, unreadMessageCount } from '@/core/collab';
import { getHelpPage, listMySupportChats, startSupportChat } from '@/core/operations';
import { getUnreadNotificationCount, isModuleOn } from '@/core/api';
import { IS_LIVE } from '@/core/api/backend';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, useT } from '@/core/i18n';
import { Button, Icon, Skeleton } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { LoungeChat } from '../collab/LoungeChat';
import { ConversationList, ConversationView } from '../collab/MessagesPage';
import { NewMessageButton } from '../collab/MessageButton';
import { NotificationList, useMyNotifications } from '../notifications/NotificationsPage';
import { SupportChatView } from './SupportChatView';
import { useDockedMode } from './DockedChats';
import { useChatIconHidden } from '@/core/settings/chatIcon';

export type DockTab = 'lounge' | 'messages' | 'notifications' | 'support' | 'help';
/**
 * The window's tabs; their names are in support.json under ChatDock.tabs. Notifications and Help only show with the
 * messenger_notifications_help switch (Joey, 2026-11-28: "Notifications, Help and Support should show up in the Messenger").
 */
const TABS: { id: DockTab; icon: ComponentProps<typeof Icon>['name'] }[] = [
  { id: 'lounge', icon: 'lounge' },
  { id: 'messages', icon: 'messages' },
  { id: 'notifications', icon: 'bell' },
  { id: 'support', icon: 'support' },
  { id: 'help', icon: 'help' },
];
/** Tabs that need the messenger_notifications_help switch. */
const EXTRA_TABS: ReadonlySet<DockTab> = new Set(['notifications', 'help']);

const PHONE_QUERY = '(max-width: 639px)';
/**
 * True on phone-width screens. With messenger_notifications_help on, phones get four tabs and Help sits at the top of
 * Support (Joey, 2026-11-28, from the preview: "Apply the suggested"); wider screens keep all five tabs.
 */
function usePhone() {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
  const [phone, setPhone] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(PHONE_QUERY);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return phone;
}

/** On a phone the window covers the page, so it steps aside after a tap that opens a page. */
function closeOnSmallScreen(close: () => void) {
  if (typeof window !== 'undefined' && window.matchMedia?.(PHONE_QUERY).matches) close();
}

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
  const { viewer, account } = useViewer();
  const { open, tab, chatId, conversationId, openDock, openTab, openConversation, showList, close } = useChatDock();
  const version = useSession((s) => s.storeVersion);
  const titleId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { data: help, isLoading: helpLoading } = useQuery({ queryKey: ['help-page', version], queryFn: getHelpPage, enabled: !!viewer.member });

  // A different account (or signing out) starts with the window closed and no chat chosen.
  const memberId = viewer.member?.id ?? null;
  useEffect(() => { useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null }); }, [memberId]);
  const dms = messageAccess(viewer).canUse;
  const { data: unread = 0 } = useQuery({ queryKey: ['unread-messages', memberId, version], queryFn: () => unreadMessageCount(viewer), enabled: dms, refetchInterval: 30_000 });
  // The Lounge chat switch hides the Lounge tab (code check H6); Support is always there.
  const loungeOn = isModuleOn('lounge_chat');
  const findMembers = dms && isModuleOn('message_member_search');
  const extra = isModuleOn('messenger_notifications_help');
  const phone = usePhone();
  // Docked desktop chat (docked_desktop_chat): the bubble column opens this window, so its round button steps aside and the
  // window docks along the bottom, left of the column.
  const docked = useDockedMode();
  // chat_icon_setting: members can keep the button to Messages; an open window keeps its button until it's closed.
  const iconHidden = useChatIconHidden();
  // Four tabs on a phone: Help lives at the top of Support there.
  const fourUp = extra && phone;
  const tabs = TABS.filter((tb) => (tb.id !== 'messages' || dms) && (tb.id !== 'lounge' || loungeOn) && (extra || !EXTRA_TABS.has(tb.id)) && !(fourUp && tb.id === 'help'));
  const wanted = fourUp && tab === 'help' ? 'support' : tab;
  const current = tabs.some((tb) => tb.id === wanted) ? wanted : tabs[0]?.id ?? 'support';
  const inside = current === 'support' ? chatId : current === 'messages' ? conversationId : null;
  // The same unread count as the bell in the header (same query, so one fetch serves both).
  const { data: unreadNotes = 0 } = useQuery({
    queryKey: ['notifications-count', account.id, version],
    queryFn: () => getUnreadNotificationCount(viewer),
    enabled: extra && Boolean(viewer.member),
    refetchInterval: IS_LIVE ? 60_000 : false,
  });
  const badge = (id: DockTab) => (id === 'messages' ? unread : id === 'notifications' ? unreadNotes : 0);

  // With five tabs the row scrolls sideways on a phone; keep the chosen one in view.
  const tabRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && extra && !fourUp) tabRowRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [open, extra, fourUp, current]);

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
    <div data-chat-dock data-open={open || undefined} className={clsx('ifc-chat-dock fixed z-40 flex flex-col items-end gap-3', docked ? 'bottom-0 end-[5.5rem]' : 'bottom-[calc(var(--ifc-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] end-3 sm:end-5 lg:bottom-5')}>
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
            className={clsx('flex h-[min(34rem,calc(100dvh-9rem))] w-[min(23rem,calc(100vw-1.5rem))] origin-bottom-right rtl:origin-bottom-left flex-col overflow-hidden border border-line bg-surface shadow-2xl shadow-black/50', docked && 'rounded-t-xl border-b-0')}
          >
            <div className="flex items-center gap-2 border-b border-line bg-ink px-3 py-2.5">
              {inside && (
                <button type="button" onClick={showList} aria-label={current === 'messages' ? t('ChatDock.allConversations') : t('ChatDock.allChats')} className="p-1 text-muted hover:text-tungsten">
                  <Icon name="chevron" className="size-4 rotate-90 rtl:-rotate-90" />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p id={titleId} className="font-display text-lg leading-tight break-words">{t(`ChatDock.tabs.${current}`)}</p>
                {/* On a phone the line stays on one line (Joey, 2026-11-28: "Shorten the wording under support so it fits on only one line"). */}
                <p className={clsx('text-[11px] text-muted', fourUp ? 'truncate' : 'break-words')}>
                  {current === 'lounge' ? t('ChatDock.loungeSub') : current === 'messages' ? t('ChatDock.messagesSub') : current === 'notifications' ? t('ChatDock.notificationsSub') : current === 'help' ? t('ChatDock.helpSub') : fourUp ? t('ChatDock.phoneSupportSub') : help?.helperOn ? t('ChatDock.helperSub', { name: helperName }) : t('ChatDock.personSub')}
                </p>
              </div>
              <button type="button" onClick={close} aria-label={t('ChatDock.minimise')} className="p-1.5 text-muted hover:text-tungsten">
                <span aria-hidden className="block h-0.5 w-3.5 bg-current" />
              </button>
            </div>
            <div ref={tabRowRef} role="tablist" aria-label={t('Inbox.chats')} className={clsx('flex border-b border-line', extra && !fourUp && 'overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden')}>
              {tabs.map((tb) => {
                const count = badge(tb.id);
                const countLabel = count > 99 ? '99+' : count;
                if (fourUp) {
                  // Phone: four equal tabs, each an icon over one word, with the unread count on the icon.
                  return (
                    <button key={tb.id} type="button" role="tab" id={`dock-tab-${tb.id}`} aria-selected={current === tb.id} aria-controls="dock-panel" onClick={() => openTab(tb.id)}
                      className={clsx('flex min-w-0 flex-1 flex-col items-center gap-0.5 border-b-2 px-0.5 pb-1.5 pt-2 text-[10.5px] font-semibold leading-tight transition',
                        current === tb.id ? 'border-tungsten text-text' : 'border-transparent text-muted hover:text-text')}>
                      <span className="relative inline-flex">
                        <Icon name={tb.icon} className={clsx('size-[18px]', current === tb.id && 'text-tungsten')} />
                        {count > 0 && <span className="absolute -end-2.5 -top-1.5 min-w-4 rounded-full bg-tungsten px-1 text-center text-[10px] font-bold leading-4 text-ink">{countLabel}{' '}<span className="sr-only">{t('ChatDock.unread')}</span></span>}
                      </span>
                      <span className="max-w-full truncate">{t(`ChatDock.tabs.${tb.id}`)}</span>
                    </button>
                  );
                }
                return (
                  <button key={tb.id} type="button" role="tab" id={`dock-tab-${tb.id}`} aria-selected={current === tb.id} aria-controls="dock-panel" onClick={() => openTab(tb.id)}
                    className={clsx(
                      'font-semibold uppercase transition',
                      // With the switch on: an icon and a smaller name on each tab, so five fit (the row scrolls if a language's words are long).
                      extra ? 'flex shrink-0 grow items-center justify-center gap-1.5 whitespace-nowrap px-2.5 py-2 text-[11px] tracking-[0.08em]' : 'min-w-0 flex-1 break-words px-2 py-2 text-xs tracking-[0.12em]',
                      current === tb.id ? 'border-b-2 border-tungsten text-text' : clsx('text-muted hover:text-text', extra && 'border-b-2 border-transparent'),
                    )}>
                    {extra && <Icon name={tb.icon} className={clsx('size-3.5 shrink-0', current === tb.id && 'text-tungsten')} />}
                    {t(`ChatDock.tabs.${tb.id}`)}{count > 0 && <span className="ms-1 rounded-full bg-tungsten px-1.5 text-[10px] text-ink">{countLabel}{' '}<span className="sr-only">{t('ChatDock.unread')}</span></span>}
                  </button>
                );
              })}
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
              {current === 'notifications' && <DockNotifications onFollow={() => closeOnSmallScreen(close)} />}
              {current === 'help' && <DockHelp helpText={help?.helpText ?? ''} loading={helpLoading} onSupport={() => openDock(null)} onFollow={() => closeOnSmallScreen(close)} />}
              {current === 'support' && (chatId
                ? <SupportChatView key={chatId} chatId={chatId} helperName={helperName} compact />
                : fourUp
                  ? <PhoneSupport helpText={help?.helpText ?? ''} loading={helpLoading} onOpen={(id) => openDock(id)} onFollow={() => closeOnSmallScreen(close)} />
                  : <ChatList onOpen={(id) => openDock(id)} />)}
            </div>
          </m.div>
        )}
      </AnimatePresence>
      {!docked && (open || !iconHidden) && <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? close() : openDock())}
        aria-expanded={open}
        aria-label={open ? t('ChatDock.minimiseChats') : unread > 0 ? t('ChatDock.openChatsUnread', { count: unread }) : t('ChatDock.openChats')}
        className="ifc-chat-fab relative flex size-14 items-center justify-center rounded-full bg-tungsten text-ink shadow-lg shadow-black/40 transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten"
      >
        <Icon name={open ? 'chevron' : 'messages'} className="size-6" />
        {!open && unread > 0 && <span aria-hidden className="absolute -end-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full border-2 border-ink bg-text text-[10px] font-bold text-ink">{unread > 9 ? '9+' : unread}</span>}
      </button>}
    </div>
  );
}

/** The member's Support chats, newest first. */
function useMySupportChats() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return useQuery({ queryKey: ['my-support-chats', viewer.member?.id, version], queryFn: () => listMySupportChats(viewer) }).data;
}

/** The member's Support chats as a list of buttons that open each one. */
type SupportChatRow = NonNullable<Awaited<ReturnType<typeof listMySupportChats>>>[number];
function SupportChatItems({ chats, onOpen }: { chats: SupportChatRow[]; onOpen: (id: string) => void }) {
  const { t } = useT('support');
  return (
    <ul aria-label={t('SupportChats.yourChats')} className="divide-y divide-line">
      {chats.map((c) => (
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
  );
}

/** The box that starts a new Support chat. */
function StartChatForm({ onOpen, className, autoFocus = false }: { onOpen: (id: string) => void; className?: string; autoFocus?: boolean }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const fieldId = useId();
  const [first, setFirst] = useState('');
  const start = useAdminMutation((body: string) => startSupportChat(viewer, body), (chat) => { setFirst(''); onOpen(chat.id); });
  const send = () => { if (first.trim() && !start.pending) start.run(first); };
  return (
    <form className={clsx('flex flex-col gap-2 p-3', className)} onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor={fieldId} className="text-xs font-medium text-muted">{t('ChatList.startNew')}</label>
      <textarea id={fieldId} className={clsx(inputClass, 'resize-none')} rows={2} maxLength={4000} value={first} onChange={(e) => setFirst(e.target.value)}
        autoFocus={autoFocus}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
        placeholder={t('ChatList.placeholder')} />
      <Errors errors={start.errors} />
      <Button type="submit" className="self-end px-4 py-2" disabled={start.pending || !first.trim()}>{t('common:send')}</Button>
    </form>
  );
}

/** Inside the window: the member's chats, newest first, and a box to start a new one. */
function ChatList({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useT('support');
  const chats = useMySupportChats();
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(chats ?? []).length > 0 ? <SupportChatItems chats={chats!} onOpen={onOpen} /> : <p className="px-4 py-6 text-sm text-muted">{t('ChatList.empty')}</p>}
      </div>
      <StartChatForm onOpen={onOpen} className="border-t border-line" />
    </div>
  );
}

/**
 * Support on a phone with messenger_notifications_help on: quick help answers first, then Contact the team (the box to
 * start a chat), then the member's chats and a link to the full Help page.
 */
function PhoneSupport({ helpText, loading, onOpen, onFollow }: { helpText: string; loading: boolean; onOpen: (id: string) => void; onFollow: () => void }) {
  const { t } = useT('support');
  const chats = useMySupportChats();
  const [contact, setContact] = useState(false);
  return (
    <div className="h-full overflow-y-auto">
      <p className="label-caps px-4 pb-1 pt-3 text-[10px] text-muted">{t('ChatDock.quickHelp')}</p>
      <HelpFolds helpText={helpText} loading={loading} className="border-b border-line" />
      <div className="border-b border-line">
        {contact ? <StartChatForm onOpen={onOpen} autoFocus /> : (
          <div className="flex flex-col gap-2 p-3">
            <Button type="button" onClick={() => setContact(true)} className="px-4 py-2 text-xs">{t('ChatDock.contactTeam')}</Button>
            <Link to="/help" onClick={onFollow} className="self-start text-xs text-tungsten hover:underline">{t('ChatDock.helpPageLink')}</Link>
          </div>
        )}
      </div>
      {(chats ?? []).length > 0 && (
        <>
          <p className="label-caps px-4 pb-1 pt-3 text-[10px] text-muted">{t('SupportChats.yourChats')}</p>
          <SupportChatItems chats={chats!} onOpen={onOpen} />
        </>
      )}
    </div>
  );
}

/** Inside the window (messenger_notifications_help): the member's notifications, the same list as the Notifications page. */
function DockNotifications({ onFollow }: { onFollow: () => void }) {
  const { t } = useT('notifications');
  const { t: ts } = useT('support');
  const { data, isLoading, unread, markRead, canDelete, remove, deleteErrors } = useMyNotifications();
  const clearable = canDelete && Boolean(data?.length);
  return (
    <div className="flex h-full flex-col">
      {(unread > 0 || clearable) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <p className="text-xs text-muted">{unread > 0 ? t('NotificationsPage.unread', { count: unread }) : t('NotificationsPage.caughtUp')}</p>
          <span className="flex gap-3">
            {unread > 0 && <button type="button" onClick={() => void markRead()} className="text-xs font-semibold text-tungsten hover:underline">{t('NotificationsPage.markAllRead')}</button>}
            {clearable && <button type="button" onClick={() => void remove()} className="text-xs text-muted hover:text-tungsten">{t('NotificationsPage.clearAll')}</button>}
          </span>
        </div>
      )}
      {deleteErrors.length > 0 && <p role="alert" className="px-3 py-1 text-xs text-danger">{deleteErrors.join(' ')}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading || !data ? <div className="p-3"><Skeleton className="h-24" /></div>
          : data.length ? <NotificationList compact items={data} markRead={markRead} onFollow={onFollow} onDelete={canDelete ? remove : undefined} />
            : <p className="px-4 py-6 text-sm text-muted">{t('NotificationsPage.emptyBody')}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs">
        <Link to="/notifications" onClick={onFollow} className="font-semibold text-tungsten hover:underline">{ts('ChatDock.seeAllNotifications')}</Link>
        <Link to="/settings" onClick={onFollow} className="text-muted hover:text-text">{ts('ChatDock.notificationSettings')}</Link>
      </div>
    </div>
  );
}

/**
 * Inside the window (messenger_notifications_help): Joey's help text from the Help & Support page, one question per
 * fold, then the way into the Support chat and a link to the full page (where Report a bug is).
 */
function DockHelp({ helpText, loading, onSupport, onFollow }: { helpText: string; loading: boolean; onSupport: () => void; onFollow: () => void }) {
  const { t } = useT('support');
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto"><HelpFolds helpText={helpText} loading={loading} /></div>
      <div className="flex flex-col gap-2 border-t border-line p-3">
        <p className="text-xs text-muted">{t('ChatDock.helpStillStuck')}</p>
        <Button type="button" onClick={onSupport} className="px-4 py-2 text-xs">{t('ChatDock.helpChat')}</Button>
        <Link to="/help" onClick={onFollow} className="self-start text-xs text-tungsten hover:underline">{t('ChatDock.helpPageLink')}</Link>
      </div>
    </div>
  );
}

/** Joey's help text from the Help & Support page, one question per fold (the same blocks as the Help page). */
function HelpFolds({ helpText, loading, className }: { helpText: string; loading: boolean; className?: string }) {
  const { t } = useT('support');
  // A blank line between sections; the first line of each is its title.
  const sections = helpText.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (loading) return <div className="p-3"><Skeleton className="h-32" /></div>;
  if (!sections.length) return <p className="px-4 py-6 text-sm text-muted">{t('HelpPage.beingWritten')}</p>;
  return (
    <ul aria-label={t('HelpPage.helpSection')} className={clsx('divide-y divide-line', className)}>
      {sections.map((s, i) => {
        const [title, ...rest] = s.split('\n');
        return (
          <li key={i}>
            {rest.length ? (
              <details className="group">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-2 px-4 py-3 text-sm font-medium break-words hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">{title}</span>
                  <Icon name="chevron" className="mt-0.5 size-4 shrink-0 text-muted transition group-open:rotate-180 group-open:text-tungsten" />
                </summary>
                <p className="px-4 pb-3 text-[13px] leading-relaxed text-muted break-words">{rest.join(' ')}</p>
              </details>
            ) : <p className="px-4 py-3 text-sm font-medium break-words">{title}</p>}
          </li>
        );
      })}
    </ul>
  );
}
