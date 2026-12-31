import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { create } from 'zustand';
import { getConversation, listConversations, markConversationRead, MESSAGE_LIMITS, MESSAGE_REACTIONS, messageAccess, reactToMessage, sendMessage, type ChatImage, type ChatImageInput, type Conversation, type DirectMessage } from '@/core/collab';
import { chatWithGuide, GUIDE_CHAT_NOTES, guideChatPerson } from '@/core/guide';
import { isModuleOn, uploadAdapterFor } from '@/core/api';
import { LIMITS } from '@/core/media/upload';
import { useSignedUrl } from '@/features/media/useSignedUrl';
import { useOnline } from '@/core/community/onlineStore';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, useT } from '@/core/i18n';
import { AiBadge, Avatar, Icon, showsAiTag, Skeleton } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { DemoAiLine } from '@/features/collab/GuideChatNotice';
import { NewMessageDialog } from '@/features/collab/MessageButton';
import { RichText } from '@/features/richtext/RichText';
import { TranslatedRichText } from '@/features/languages/Translated';
import { useChatIconHidden } from '@/core/settings/chatIcon';
import { useChatDock } from './ChatDock';
import { ChatHeadCallButtons, ChatHeadSubline } from '@/features/messenger/ChatHeadParts';
import { useChatHeadsOn } from '@/features/messenger/CallLayer';

/**
 * Docked desktop chat (Joey, 2026-11-28: "any way to make the messaging on desktop mimic facebooks messaging?", then
 * "Build it" after the preview), behind the docked_desktop_chat switch, off to start. On wide screens recent
 * conversations sit as a column of photo bubbles on the right edge; a click opens a small chat window docked along the
 * bottom. Up to three stay open side by side; each can be minimised back to its bubble or closed, and they stay put as
 * members move around the site. Phones keep the tabbed chat window.
 */
export const DESKTOP_QUERY = '(min-width: 1024px)';
const MAX_OPEN = 3;
const MAX_BUBBLES = 5;

function useWide() {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DESKTOP_QUERY);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return wide;
}

/** True when the docked layout is in use: the switch is on, the screen is wide, and the member can use Messages. */
export function useDockedMode(): boolean {
  const { viewer } = useViewer();
  const wide = useWide();
  return wide && Boolean(viewer.member) && isModuleOn('docked_desktop_chat') && messageAccess(viewer).canUse;
}

/** Which conversations are docked (newest first) and which of those are minimised back to their bubble. */
interface DockedState {
  open: string[];
  minimised: string[];
  /** Chats closed with the close button, and when (messenger_chat_heads: their bubble stays away until a new message). */
  closedAt: Record<string, string>;
  openChat: (id: string) => void;
  minimise: (id: string) => void;
  closeChat: (id: string) => void;
  reset: () => void;
}
export const useDockedChats = create<DockedState>((set) => ({
  open: [],
  minimised: [],
  closedAt: {},
  // A chat pushed out of the three open ones leaves the minimised list too, so it never shows twice in the column (code check L1).
  openChat: (id) => set((s) => {
    const open = [id, ...s.open.filter((x) => x !== id)].slice(0, MAX_OPEN);
    const closedAt = { ...s.closedAt };
    delete closedAt[id];
    return { open, minimised: s.minimised.filter((x) => x !== id && open.includes(x)), closedAt };
  }),
  minimise: (id) => set((s) => ({ minimised: s.minimised.includes(id) ? s.minimised : [...s.minimised, id] })),
  closeChat: (id) => set((s) => ({ open: s.open.filter((x) => x !== id), minimised: s.minimised.filter((x) => x !== id), closedAt: { ...s.closedAt, [id]: new Date().toISOString() } })),
  reset: () => set({ open: [], minimised: [], closedAt: {} }),
}));

/** The bubble column and the docked chat windows. Renders nothing unless the docked layout is in use. */
export function DockedChats() {
  const heads = useChatHeadsOn();
  // Messenger chat heads (messenger_chat_heads, off to start) have their own layout; switched off, this is exactly as before.
  return heads ? <ChatHeads /> : <ClassicDockedChats />;
}

function ClassicDockedChats() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const on = useDockedMode();
  const iconHidden = useChatIconHidden();
  const version = useSession((s) => s.storeVersion);
  const memberId = viewer.member?.id ?? null;
  const { open, minimised, openChat, minimise, closeChat, reset } = useDockedChats();
  const dockOpen = useChatDock((s) => s.open);
  const [writing, setWriting] = useState(false);
  // A different account (or signing out) starts with nothing docked.
  useEffect(() => { reset(); }, [memberId, reset]);
  const { data: conversations } = useQuery({
    queryKey: ['conversations', memberId, false, version], queryFn: () => listConversations(viewer, false), enabled: on, refetchInterval: 15_000,
  });
  if (!on) return null;
  const all = conversations ?? [];
  const byId = new Map(all.map((c) => [c.id, c]));
  const showing = open.filter((id) => !minimised.includes(id));
  // Minimised chats come first in the column, then the most recent others that aren't open.
  const rest = iconHidden ? [] : all.filter((c) => !open.includes(c.id));
  const bubbles = [...minimised.filter((id) => open.includes(id)).map((id) => byId.get(id)).filter((c): c is Conversation => Boolean(c)), ...rest].slice(0, MAX_BUBBLES);
  const more = iconHidden ? 0 : Math.max(0, all.length - showing.length - bubbles.length);

  return (
    <>
      {/* The chat windows sit left of the bubble column, and left of the tabbed window when that is open too. */}
      <div className={clsx('fixed bottom-0 z-40 flex flex-row-reverse items-end gap-3', dockOpen ? 'right-[calc(5.5rem+23rem+0.75rem)]' : 'right-[5.5rem]')}>
        {showing.map((id) => <DockedConversation key={id} id={id} onMinimise={() => minimise(id)} onClose={() => closeChat(id)} />)}
      </div>
      {/* Kept to Messages (chat_icon_setting): elsewhere only a chat this member folded away keeps its bubble. */}
      {(!iconHidden || bubbles.length > 0) && <nav aria-label={t('Docked.recent')} className="fixed bottom-5 right-5 z-40 flex flex-col items-center gap-3">
        {bubbles.map((c) => (
          <button key={c.id} type="button" onClick={() => openChat(c.id)} title={c.member.displayName}
            aria-label={c.unread ? t('Docked.openUnread', { name: c.member.displayName, count: c.unread }) : t('Docked.open', { name: c.member.displayName })}
            className="relative rounded-[22%] shadow-lg shadow-black/40 transition hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten">
            <Avatar member={c.member} size="md" liveAs={null} />
            {c.unread > 0 && <span aria-hidden className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full border-2 border-ink bg-tungsten px-1 text-center text-[10px] font-bold leading-4 text-ink">{c.unread > 9 ? '9+' : c.unread}</span>}
          </button>
        ))}
        {more > 0 && (
          <button type="button" onClick={() => useChatDock.getState().openTab('messages')} aria-label={t('Docked.more', { count: more })}
            className="grid size-11 place-items-center rounded-[22%] bg-surface-2 text-sm font-bold text-text shadow-lg shadow-black/40 hover:text-tungsten">+{more > 99 ? 99 : more}</button>
        )}
        {/* The tabbed window (Lounge, Messages, Support and the rest) stays one click away. */}
        {!iconHidden && <button type="button" onClick={() => (dockOpen ? useChatDock.getState().close() : useChatDock.getState().openDock())} aria-expanded={dockOpen} aria-label={t('Docked.allChats')} title={t('Docked.allChats')}
          className="grid size-11 place-items-center rounded-full border border-line bg-surface text-text shadow-lg shadow-black/40 hover:text-tungsten">
          <Icon name="messages" className="size-5" />
        </button>}
        {!iconHidden && isModuleOn('message_member_search') && (
          <button type="button" onClick={() => setWriting(true)} aria-label={t('Docked.newMessage')} title={t('Docked.newMessage')}
            className="grid size-12 place-items-center rounded-full bg-tungsten text-ink shadow-lg shadow-black/40 transition hover:brightness-110">
            <Icon name="pen" className="size-5" />
          </button>
        )}
      </nav>}
      {writing && <NewMessageDialog onClose={() => setWriting(false)} onOpen={(id) => { setWriting(false); openChat(id); }} />}
    </>
  );
}

/**
 * Messenger chat heads (MSG-001; owner, Dec 17, 2026), behind messenger_chat_heads, off to start. The chat windows are the
 * docked ones, with a Messenger header: photo, name, when they were last active, Call, Video call, Minimise and Close.
 * Minimise folds a chat into a round photo bubble on the right edge; a click reopens it as it was left (the window stays
 * mounted, so a half-written message is still there). Close removes the window and its bubble; the conversation stays in
 * Messages, and a new message from them brings a bubble back. Several minimised chats stack as several bubbles. On a phone
 * one chat shows at a time, above the bottom of the screen, and the tabbed chat button stays where it is.
 */
function ChatHeads() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const wide = useWide();
  const iconHidden = useChatIconHidden();
  const version = useSession((s) => s.storeVersion);
  const memberId = viewer.member?.id ?? null;
  const { open, minimised, closedAt, openChat, minimise, closeChat, reset } = useDockedChats();
  const dockOpen = useChatDock((s) => s.open);
  const [writing, setWriting] = useState(false);
  useEffect(() => { reset(); }, [memberId, reset]);
  const { data: conversations } = useQuery({
    queryKey: ['conversations', memberId, false, version], queryFn: () => listConversations(viewer, false), refetchInterval: 15_000,
  });
  const all = conversations ?? [];
  const byId = new Map(all.map((c) => [c.id, c]));
  const unminimised = open.filter((id) => !minimised.includes(id));
  // A phone has room for one chat window; the others wait as bubbles.
  const visible = wide ? unminimised : unminimised.slice(0, 1);
  const headIds = open.filter((id) => !visible.includes(id));
  const heads = headIds.map((id) => byId.get(id)).filter((c): c is Conversation => Boolean(c));
  // Like Messenger, a new message pops a bubble up; one closed with the close button stays away until the next one.
  const waiting = iconHidden ? [] : all.filter((c) => !open.includes(c.id) && c.unread > 0 && !(closedAt[c.id] && c.lastMessageAt <= closedAt[c.id]!));
  const bubbles = [...heads, ...waiting].slice(0, wide ? MAX_BUBBLES : 4);

  return (
    <>
      <div className={clsx('fixed bottom-0 z-40 flex flex-row-reverse items-end gap-3', wide ? (dockOpen ? 'right-[calc(5.5rem+23rem+0.75rem)]' : 'right-[5.5rem]') : 'left-2 right-[4.25rem]')}>
        {open.map((id) => (
          <DockedConversation key={id} id={id} heads hidden={!visible.includes(id)}
            onMinimise={() => minimise(id)} onClose={() => closeChat(id)} />
        ))}
      </div>
      {(!iconHidden || bubbles.length > 0) && <nav aria-label={t('Docked.recent')} className={clsx('fixed z-40 flex flex-col items-center gap-3', wide ? 'bottom-5 right-5' : 'bottom-40 right-2.5')}>
        {bubbles.map((c) => (
          // On a very short screen the bubbles sit side by side, and only the newest shows beside an open chat (styles.css).
          <span key={c.id} className={clsx('group relative ifc-chat-head', visible.length > 0 && 'ifc-chat-head-beside')}>
            <button type="button" onClick={() => openChat(c.id)} title={c.member.displayName}
              aria-label={c.unread ? t('Docked.openUnread', { name: c.member.displayName, count: c.unread }) : t('Docked.open', { name: c.member.displayName })}
              className="block rounded-full shadow-lg shadow-black/40 transition hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten">
              <Avatar member={c.member} size={wide ? 'md' : 'sm'} shape="round" liveAs={null} className={clsx('!rounded-full', wide ? '!size-12' : '!size-11')} />
              {c.unread > 0 && <span aria-hidden className="absolute -right-1 -top-1 min-w-5 rounded-full border-2 border-ink bg-tungsten px-1 text-center text-[10px] font-bold leading-4 text-ink">{c.unread > 9 ? '9+' : c.unread}</span>}
            </button>
            {open.includes(c.id) && (
              <button type="button" onClick={() => closeChat(c.id)} aria-label={t('Docked.close', { name: c.member.displayName })}
                className="absolute -left-1.5 -top-1.5 grid size-5 place-items-center rounded-full border border-line bg-surface text-[11px] leading-none text-text opacity-0 shadow focus:opacity-100 group-hover:opacity-100">×</button>
            )}
          </span>
        ))}
        {wide && !iconHidden && (
          <>
            <button type="button" onClick={() => (dockOpen ? useChatDock.getState().close() : useChatDock.getState().openDock())} aria-expanded={dockOpen} aria-label={t('Docked.allChats')} title={t('Docked.allChats')}
              className="grid size-11 place-items-center rounded-full border border-line bg-surface text-text shadow-lg shadow-black/40 hover:text-tungsten">
              <Icon name="messages" className="size-5" />
            </button>
            {isModuleOn('message_member_search') && (
              <button type="button" onClick={() => setWriting(true)} aria-label={t('Docked.newMessage')} title={t('Docked.newMessage')}
                className="grid size-12 place-items-center rounded-full bg-tungsten text-ink shadow-lg shadow-black/40 transition hover:brightness-110">
                <Icon name="pen" className="size-5" />
              </button>
            )}
          </>
        )}
      </nav>}
      {writing && <NewMessageDialog onClose={() => setWriting(false)} onOpen={(id) => { setWriting(false); openChat(id); }} />}
    </>
  );
}

const EMOJI = ['😀', '😂', '😍', '🥹', '😮', '😢', '🙏', '👍', '👏', '🔥', '🎬', '🎥', '🎉', '💯', '✨', '❤️'];
const dayKey = (iso: string) => iso.slice(0, 10);

/** One docked chat window: header with the member, the messages with date dividers, and an "Aa" box with emoji and a heart. */
/**
 * A photo in a docked chat message (chat_photos). Private: on Cloudflare it comes through a short-lived signed link
 * that only the two members can get; in the preview it is the browser's own copy. A click opens it full size.
 */
function ChatPhoto({ image, label }: { image: ChatImage; label: string }) {
  const signed = useSignedUrl(image.bucket, image.url ? undefined : image.path);
  const src = image.url ?? signed.url;
  const ratio = image.width && image.height ? `${image.width} / ${image.height}` : undefined;
  if (!src) return <span className="block h-32 w-44 animate-pulse rounded-xl bg-surface-2" aria-label={label} role="img" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl">
      <img src={src} alt={label} loading="lazy" style={{ aspectRatio: ratio }} className="max-h-56 w-full max-w-[13rem] object-cover" />
    </a>
  );
}

/** The reactions under a message, each a button that adds or takes back yours (message_reactions). */
function ReactionRow({ msg, onPick }: { msg: DirectMessage; onPick: (emoji: string | null) => void }) {
  const { t } = useT('support');
  if (!msg.reactions?.length) return null;
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      {msg.reactions.map((r) => (
        <button key={r.emoji} type="button" onClick={() => onPick(r.mine ? null : r.emoji)} aria-pressed={r.mine}
          aria-label={t('Docked.reactionCount', { emoji: r.emoji, count: r.count })}
          className={clsx('rounded-full border px-1.5 text-[11px] leading-5', r.mine ? 'border-tungsten bg-tungsten/15' : 'border-line bg-surface-2')}>
          {r.emoji}{r.count > 1 && <span className="ms-0.5 text-muted">{r.count}</span>}
        </button>
      ))}
    </span>
  );
}

/** The small smiley beside a message that opens the six reactions; shows on hover or keyboard focus. */
function ReactButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useT('support');
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-label={t('Docked.react')}
      className={clsx('mb-1 grid size-6 shrink-0 place-items-center rounded-full text-xs text-muted hover:bg-surface-2 focus:opacity-100 group-hover:opacity-100', open ? 'opacity-100' : 'opacity-0')}>☺</button>
  );
}

function DockedConversation({ id, onMinimise, onClose, heads = false, hidden = false }: { id: string; onMinimise: () => void; onClose: () => void; heads?: boolean; hidden?: boolean }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const me = viewer.member?.id;
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const fieldId = useId();
  const endRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState('');
  const [reactingTo, setReactingTo] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const { data, isLoading } = useQuery({ queryKey: ['conversation', id, me, version], queryFn: () => getConversation(viewer, id), refetchInterval: 8_000 });
  const online = useOnline((s) => (data ? s.ids.has(data.conversation.member.id) : false));
  const send = useAdminMutation(({ body, image }: { body: string; image?: ChatImageInput }) => sendMessage(viewer, data!.conversation.member.id, body, image), () => setText(''));
  const react = useAdminMutation(({ message, emoji }: { message: string; emoji: string | null }) => reactToMessage(viewer, id, message, emoji), () => setReactingTo(null));
  const ask = useAdminMutation((body: string) => chatWithGuide(viewer, data!.conversation.member.id, body), (r) => {
    if (r.status === 'sent') { setText(''); setNote(r.replyNote ?? ''); } else setNote(`${GUIDE_CHAT_NOTES[r.status]} ${guideChatPerson()}`);
  });
  const unread = data?.conversation.unread ?? 0;
  useEffect(() => {
    // A chat folded into its bubble (messenger_chat_heads) keeps its unread count until it is opened again.
    if (unread > 0 && !hidden) void markConversationRead(viewer, id).then(() => Promise.all(['conversations', 'unread-messages'].map((k) => qc.invalidateQueries({ queryKey: [k] }))));
  }, [id, unread, viewer, qc, hidden]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [data?.messages.length]);

  const c = data?.conversation;
  const isGuide = Boolean(c?.member.isAi);
  const busy = send.pending || ask.pending;
  const go = (body: string) => {
    if (!body.trim() || busy || !c?.canReply) return;
    if (isGuide) ask.run(body); else send.run({ body });
  };
  const name = c?.member.displayName ?? '';
  // The three extras of docked chat, each behind its own switch and never for the AI guide.
  const photosOn = !isGuide && isModuleOn('chat_photos');
  const reactionsOn = !isGuide && isModuleOn('message_reactions');
  const seenOn = !isGuide && isModuleOn('read_receipts');
  const lastMine = data ? [...data.messages].reverse().find((m) => m.senderId === me) : undefined;
  const seenId = seenOn && lastMine && c?.theirReadAt && c.theirReadAt >= lastMine.createdAt ? lastMine.id : null;

  const pickPhoto = async (file: File | undefined) => {
    if (photoInput.current) photoInput.current.value = '';
    if (!file || !c?.canReply) return;
    if (!(LIMITS.imageTypes as readonly string[]).includes(file.type)) return setPhotoNote(t('Docked.photoType'));
    if (file.size > LIMITS.maxImageBytes) return setPhotoNote(t('Docked.photoSize'));
    setPhotoNote('');
    setUploading(true);
    try {
      const up = await uploadAdapterFor({ purpose: 'post' }).upload(file, {});
      send.run({ body: text.trim() ? text : '', image: { path: up.path ?? up.url, width: up.width ?? null, height: up.height ?? null, ...(up.path ? {} : { url: up.url }) } });
    } catch (e) {
      setPhotoNote(e instanceof Error && e.message ? e.message : t('Docked.photoFailed'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <section hidden={hidden} aria-label={t('Docked.window', { name })} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onMinimise(); } }}
      className={clsx(hidden ? 'hidden' : 'flex', 'h-[min(28.5rem,calc(100dvh-5rem))] flex-col overflow-hidden rounded-t-xl border border-b-0 border-line bg-surface shadow-2xl shadow-black/50', heads ? 'w-full sm:w-[20.5rem]' : 'w-[20.5rem]')}>
      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
        {c ? (
          <Link to={`/messages/${id}`} title={t('Docked.openFull')} className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 hover:bg-surface-2">
            <Avatar member={c.member} size="sm" liveAs={null} />
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">{name}</span>{showsAiTag(c.member) && <AiBadge />}<Icon name="chevron" className="size-3.5 shrink-0 text-tungsten" /></span>
              {heads ? <ChatHeadSubline memberId={c.member.id} online={online} isAi={isGuide} /> : online && <span className="block text-[11px] text-muted">{t('Docked.activeNow')}</span>}
            </span>
          </Link>
        ) : <span className="flex-1" />}
        {heads && c && !isGuide && <ChatHeadCallButtons member={c.member} canCall={c.canReply} onNote={setNote} />}
        <button type="button" onClick={onMinimise} aria-label={t('Docked.minimise', { name })} className="grid size-8 shrink-0 place-items-center rounded-md text-tungsten hover:bg-surface-2">
          <span aria-hidden className="block h-0.5 w-3.5 bg-current" />
        </button>
        <button type="button" onClick={onClose} aria-label={t('Docked.close', { name })} className="grid size-8 shrink-0 place-items-center rounded-md text-tungsten hover:bg-surface-2">
          <span aria-hidden className="text-lg leading-none">×</span>
        </button>
      </div>
      {c && (c.member.isDemo || isGuide) && <DemoAiLine />}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {isLoading ? <Skeleton className="h-32" /> : !data ? <p className="text-sm text-muted">{t('Docked.unavailable')}</p> : (
          <ol aria-label={t('Docked.messagesWith', { name })} className="flex flex-col gap-2">
            {data.messages.map((msg, i) => {
              const mine = msg.senderId === me;
              const newDay = i === 0 || dayKey(data.messages[i - 1]!.createdAt) !== dayKey(msg.createdAt);
              return (
                <Fragment key={msg.id}>
                  {newDay && <li aria-hidden className="my-1 self-center text-[11px] text-muted">{fmtDateTime(msg.createdAt, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</li>}
                  <li className={clsx('group flex items-end gap-2', mine && 'justify-end')}>
                    {!mine && <Avatar member={c!.member} size="sm" liveAs={null} onlineDot={false} className="!size-7 shrink-0" />}
                    {mine && reactionsOn && <ReactButton open={reactingTo === msg.id} onToggle={() => setReactingTo((r) => (r === msg.id ? null : msg.id))} />}
                    <div className={clsx('flex max-w-[78%] flex-col', mine ? 'items-end' : 'items-start')}>
                      {msg.image && <ChatPhoto image={msg.image} label={t('Docked.photoFrom', { name: mine ? t('Docked.you') : name })} />}
                      {msg.body && (
                        <div title={fmtDateTime(msg.createdAt, { hour: 'numeric', minute: '2-digit' })}
                          className={clsx('rounded-2xl px-3 py-2 text-[13.5px]', msg.image && 'mt-1', mine ? 'rounded-br-md bg-tungsten text-ink [&_a]:text-ink [&_a]:underline [&_.mention]:text-ink' : 'rounded-bl-md bg-surface-2 text-text')}>
                          <span className="sr-only">{mine ? t('Docked.you') : name}: </span>
                          {mine ? <RichText text={msg.body} size="sm" /> : <TranslatedRichText kind="message" id={msg.id} text={msg.body} size="sm" />}
                        </div>
                      )}
                      {reactingTo === msg.id && (
                        <span role="group" aria-label={t('Docked.react')} className="mt-1 flex gap-0.5 rounded-full border border-line bg-surface-2 px-1 py-0.5 shadow-lg">
                          {MESSAGE_REACTIONS.map((e) => {
                            const isMine = msg.reactions?.some((r) => r.mine && r.emoji === e);
                            return <button key={e} type="button" aria-label={t('Docked.reactWith', { emoji: e })} aria-pressed={Boolean(isMine)} disabled={react.pending}
                              onClick={() => react.run({ message: msg.id, emoji: isMine ? null : e })} className="rounded-full p-1 text-base hover:bg-surface">{e}</button>;
                          })}
                        </span>
                      )}
                      {reactionsOn && <ReactionRow msg={msg} onPick={(emoji) => react.run({ message: msg.id, emoji })} />}
                      {seenId === msg.id && <span className="mt-0.5" aria-label={t('Docked.seen', { name })} role="img"><Avatar member={c!.member} size="sm" liveAs={null} onlineDot={false} className="!size-3.5" /></span>}
                    </div>
                    {!mine && reactionsOn && <ReactButton open={reactingTo === msg.id} onToggle={() => setReactingTo((r) => (r === msg.id ? null : msg.id))} />}
                  </li>
                </Fragment>
              );
            })}
          </ol>
        )}
        <div ref={endRef} />
      </div>
      {note && <p role="status" className="px-3 text-xs text-muted">{note}</p>}
      {(photoNote || uploading) && <p role="status" className="px-3 text-xs text-muted">{uploading ? t('Docked.photoUploading') : photoNote}</p>}
      <div className="px-3"><Errors errors={[...send.errors, ...ask.errors, ...react.errors]} /></div>
      {c?.canReply ? (
        <form className="relative flex items-end gap-1.5 px-2 pb-2.5 pt-1.5" onSubmit={(e) => { e.preventDefault(); go(text); }}>
          {picking && (
            <div role="group" aria-label={t('Docked.emoji')} className="absolute bottom-full left-2 right-2 mb-1 grid grid-cols-8 gap-1 rounded-lg border border-line bg-surface-2 p-2 shadow-xl">
              {EMOJI.map((e) => <button key={e} type="button" onClick={() => { setText((s) => s + e); setPicking(false); }} className="rounded p-1 text-lg hover:bg-surface">{e}</button>)}
            </div>
          )}
          {photosOn && (
            <>
              <input ref={photoInput} type="file" accept={LIMITS.imageTypes.join(',')} className="hidden" aria-hidden tabIndex={-1} onChange={(e) => void pickPhoto(e.target.files?.[0])} />
              <button type="button" onClick={() => photoInput.current?.click()} disabled={uploading || busy} aria-label={t('Docked.photo')}
                className="mb-1 grid size-8 shrink-0 place-items-center rounded-full text-tungsten hover:bg-surface-2 disabled:opacity-60"><Icon name="image" className="size-5" /></button>
            </>
          )}
          <label htmlFor={fieldId} className="sr-only">{t('Docked.messageField', { name })}</label>
          <div className="flex min-w-0 flex-1 items-end rounded-[1.1rem] bg-surface-2 pe-1 ps-3 focus-within:ring-2 focus-within:ring-tungsten/60">
            <textarea id={fieldId} rows={1} maxLength={MESSAGE_LIMITS.body} value={text} placeholder={t('Docked.placeholder')} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(text); } }}
              className="max-h-24 min-w-0 flex-1 resize-none bg-transparent py-2 text-[13.5px] text-text outline-none placeholder:text-muted" />
            <button type="button" onClick={() => setPicking((p) => !p)} aria-expanded={picking} aria-label={t('Docked.emoji')} className="mb-1 grid size-7 shrink-0 place-items-center rounded-full text-base hover:bg-surface">🙂</button>
          </div>
          {text.trim()
            ? <button type="submit" disabled={busy} className="grid h-9 shrink-0 place-items-center rounded-full bg-tungsten px-3 text-xs font-semibold text-ink disabled:opacity-60">{t('common:send')}</button>
            : <button type="button" onClick={() => go('❤️')} disabled={busy} aria-label={t('Docked.sendHeart')} className="grid size-9 shrink-0 place-items-center rounded-full text-tungsten hover:bg-surface-2"><Icon name="heart" className="size-5 fill-current" /></button>}
        </form>
      ) : c ? <p className="border-t border-line p-3 text-xs text-muted">{t('Docked.notTaking', { name })}</p> : null}
    </section>
  );
}
