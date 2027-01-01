import * as Dialog from '@radix-ui/react-dialog';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { listConversations, messageAccess, unreadMessageCount } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Icon, Skeleton, isRtl } from '@/design-system';
import { NewMessageButton } from '@/features/collab/MessageButton';
import { goldButton, StudioTabs } from '@/features/studio/kit';
import { ChatPane } from './messages/ChatPane';
import { ConversationRows } from './messages/ConversationRows';
import { StudioIcon } from './messages/icons';
import { useT } from '@/core/i18n';

type Tab = 'all' | 'unread';
// The shared New message button is the design system's big uppercase button; these bring it to the mockup's size.
const newMessage = clsx(goldButton, 'px-5! py-2.5! normal-case! tracking-normal! text-sm!');
const iconButton = 'relative grid size-10 place-items-center rounded-full text-muted transition hover:text-tungsten data-[state=open]:bg-tungsten-soft data-[state=open]:text-tungsten';

/** True on screens wide enough to show the list and the chat side by side. */
function useWide() {
  const query = '(min-width: 768px)';
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return wide;
}

/**
 * The Studio top bar's messages icon and its dropdown panel (Joey's mockup, 2026-11-15): your conversations on the left,
 * the open one on the right with call buttons, a composer, and the full page one click away. Esc closes it and focus goes
 * back to the icon. A full-screen sheet on phones.
 */
export function MessagesPanel() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const canUse = messageAccess(viewer).canUse;
  const { t } = useT('studio');
  const { data: unread = 0 } = useQuery({ queryKey: ['unread-messages', viewer.member?.id, version], queryFn: () => unreadMessageCount(viewer), enabled: canUse, refetchInterval: 30_000, placeholderData: keepPreviousData });
  const [open, setOpen] = useState(false);
  const [pointer, setPointer] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  // Close when a link inside (a profile, the full page, a call) takes you somewhere else.
  useEffect(() => { setOpen(false); }, [pathname]);

  // Below Messages' tier the icon goes to the page, which explains how to get it.
  if (!canUse) return <Link to="/messages" className={iconButton} aria-label={t('Messages.title')}><Icon name="messages" className="size-5" /></Link>;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        // Put the little pointer under the icon (the panel's end edge sits 16px from the window's: the right, or the left in Arabic).
        const r = trigger.current?.getBoundingClientRect();
        const middle = r ? r.left + r.width / 2 : 0;
        if (o && r && r.width) setPointer(Math.max(16, (isRtl() ? middle : window.innerWidth - middle) - 16 - 8));
      }}
    >
      <Dialog.Trigger ref={trigger} className={iconButton} aria-label={unread ? t('Messages.unreadLabel', { count: unread }) : t('Messages.title')}>
        <Icon name="messages" className="size-5" />
        {unread > 0 && <span aria-hidden className="absolute -end-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-tungsten px-1 text-[10px] font-bold text-ink ring-2 ring-ink">{unread > 9 ? '9+' : unread}</span>}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 md:bg-black/20" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col bg-surface text-text md:inset-auto md:end-4 md:top-[4.5rem] md:h-[min(560px,calc(100dvh-6rem))] md:w-[min(850px,calc(100vw-2rem))] md:rounded-2xl md:border md:border-tungsten/70 md:shadow-2xl md:shadow-black/70"
        >
          {pointer !== null && <span aria-hidden style={{ insetInlineEnd: pointer }} className="absolute -top-2 hidden size-4 rotate-45 border-l border-t border-tungsten/70 bg-surface md:block" />}
          <PanelBody />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PanelBody() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const navigate = useNavigate();
  const wide = useWide();
  const { t } = useT('studio');
  const [tab, setTab] = useState<Tab>('all');
  const [current, setCurrent] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['studio-panel', 'conversations', account.id, version], queryFn: () => listConversations(viewer), refetchInterval: 15_000, placeholderData: keepPreviousData });
  const all = data ?? [];
  const unreadCount = all.filter((c) => c.unread > 0).length;
  // Keep the open conversation in the Unread list after it's been read, so it doesn't jump away.
  const shown = tab === 'unread' ? all.filter((c) => c.unread > 0 || c.id === current) : all;
  const first = all[0]?.id;

  // On wide screens open the newest conversation straight away, as in the mockup; phones start on the list.
  useEffect(() => {
    if (wide && !current && first) setCurrent(first);
  }, [wide, current, first]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start gap-3 px-5 pt-4">
        <span className="mt-1.5 text-tungsten"><Icon name="messages" className="size-7" /></span>
        <div className="min-w-0 flex-1">
          <Dialog.Title className="font-display text-3xl leading-tight">{t('Messages.title')}</Dialog.Title>
          <StudioTabs
            label={t('Messages.which')}
            current={tab}
            onChange={setTab}
            tabs={[{ id: 'all', label: t('Messages.all') }, { id: 'unread', label: t('Messages.unreadTab', { count: unreadCount }) }]}
            className="mt-1 border-b-0"
          />
        </div>
        <NewMessageButton className={clsx(newMessage, 'mt-1 hidden sm:inline-flex')} />
        <Link
          to={current ? `/messages/${current}` : '/messages'}
          className="mt-1 grid size-10 shrink-0 place-items-center rounded-lg border border-line text-text hover:border-tungsten/70 hover:text-tungsten"
          aria-label={t('Messages.openFull')}
        >
          <StudioIcon name="expand" className="size-[18px]" />
        </Link>
        <Dialog.Close className="mt-1 grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:text-tungsten md:hidden" aria-label={t('Messages.close')}>
          <Icon name="plus" className="size-5 rotate-45" />
        </Dialog.Close>
      </div>
      <div className="px-5 pb-2 sm:hidden"><NewMessageButton className={clsx(newMessage, 'w-full')} /></div>

      {!data ? <Skeleton className="m-5 h-40" />
        : !all.length ? (
          <div className="grid flex-1 place-items-center border-t border-line p-8 text-center">
            <div className="flex max-w-sm flex-col items-center gap-3">
              <Icon name="messages" className="size-8 text-tungsten" />
              <p className="font-display text-2xl">{t('Messages.emptyTitle')}</p>
              <p className="text-sm text-muted">{t('Messages.emptyBody')}</p>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 border-t border-line md:grid-cols-[19rem_1fr]">
            <div role="tabpanel" aria-label={tab === 'all' ? t('Messages.allConversations') : t('Messages.unreadConversations')} className={clsx('min-h-0 overflow-y-auto border-line md:border-e', current && 'hidden md:block')}>
              {shown.length
                ? <ConversationRows label={t('Messages.yourConversations')} conversations={shown} current={current} onOpen={setCurrent} />
                : <p className="px-5 py-6 text-sm text-muted">{t('Messages.caughtUp')}</p>}
            </div>
            <div className={clsx('min-h-0', !current && 'hidden md:block')}>
              {current
                ? <ChatPane key={current} id={current} onBack={wide ? undefined : () => setCurrent(null)} onClosed={() => setCurrent(null)} onCall={(m) => navigate(`/meetings/${m}`)} />
                : <p className="p-6 text-sm text-muted">{t('Messages.choose')}</p>}
            </div>
          </div>
        )}
    </div>
  );
}
