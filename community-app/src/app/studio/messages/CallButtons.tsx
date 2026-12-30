import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { sendMessage, type Conversation } from '@/core/collab';
import { callAccess, callsOffNote, endMeeting, startPrivateCall, type CallKind } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { siteUrl } from '@/core/email/labEmails';
import { StudioIcon } from './icons';
import { useAfterWrite } from '@/core/useAfterWrite';
import { t as tr, useT } from '@/core/i18n';
import { useChatHeadsOn, useStartCall } from '@/features/messenger/CallLayer';

const roundButton = 'grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-text transition hover:border-tungsten/70 hover:text-tungsten disabled:cursor-not-allowed';

/** The words posted into the chat when a call starts, so the other member can join. */
export const callInvite = (name: string, meetingId: string) => tr('studio:Calls.invite', { name, url: `${siteUrl()}/meetings/${meetingId}` });

/**
 * The phone and video buttons in a 1:1 chat (Joey: "Hook them up"). Each starts a private meeting with just this member
 * through the Live module, then posts the invite in the chat with sendMessage. Live's meetings have no audio-only mode,
 * so both buttons start the same room (cameras stay off until each person turns theirs on). While Meetings are switched
 * off in Admin, Live, the buttons stay and say so, and nothing is created.
 */
export function CallButtons({ conversation, onStarted }: { conversation: Conversation; onStarted: (meetingId: string) => void }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const afterWrite = useAfterWrite();
  const { t } = useT('studio');
  const { data: access } = useQuery({ queryKey: ['call-access', account.id, version], queryFn: () => callAccess(viewer), enabled: Boolean(viewer.member) });
  const [note, setNote] = useState<{ text: string; tier?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // Messenger chat heads (messenger_chat_heads): the buttons ring the other member instead of posting a meeting link.
  const heads = useChatHeadsOn();
  const ring = useStartCall();
  const them = conversation.member;
  // An AI guide can't take a call, and nobody can call someone they can't write to.
  if (them.isAi) return null;

  async function call(kind: CallKind) {
    setNote(null);
    if (!conversation.canReply) return;
    if (heads) {
      setBusy(true);
      const error = await ring(them.id, kind);
      setBusy(false);
      if (error) setNote({ text: error });
      return;
    }
    const now = access ?? await callAccess(viewer);
    if (!now.on) { setNote({ text: callsOffNote() }); return; }
    if (!now.canCall) { setNote({ text: t('Calls.tier'), tier: true }); return; }
    setBusy(true);
    try {
      const started = await startPrivateCall(viewer, them.id, kind);
      if (!started.ok) { setNote({ text: started.errors[0] ?? t('Calls.couldntStart') }); return; }
      const sent = await sendMessage(viewer, them.id, callInvite(viewer.member?.displayName ?? t('Calls.aMember'), started.value));
      if (!sent.ok) {
        // No invite, no call: close the room again so nobody is left waiting in it.
        await endMeeting(viewer, started.value);
        setNote({ text: sent.errors[0] ?? t('Calls.inviteFailed') });
        return;
      }
      await afterWrite();
      onStarted(started.value);
    } finally {
      setBusy(false);
    }
  }

  const off = !conversation.canReply;
  return (
    <div className="relative flex items-center gap-2">
      <button type="button" className={roundButton} onClick={() => void call('voice')} disabled={off || busy} aria-label={t('Calls.call', { name: them.displayName })}>
        <StudioIcon name="phone" className="size-[18px]" />
      </button>
      <button type="button" className={roundButton} onClick={() => void call('video')} disabled={off || busy} aria-label={t('Calls.video', { name: them.displayName })}>
        <StudioIcon name="video" className="size-[18px]" />
      </button>
      {note && (
        <p role="status" className="absolute right-0 top-full z-10 mt-2 w-64 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs text-text shadow-xl shadow-black/50">
          {note.text}
          {note.tier && <> <Link to="/settings#membership" className="text-tungsten underline-offset-4 hover:underline">{t('Calls.memberships')}</Link></>}
        </p>
      )}
    </div>
  );
}
