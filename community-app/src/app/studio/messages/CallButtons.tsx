import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { sendMessage, type Conversation } from '@/core/collab';
import { callAccess, CALLS_OFF_NOTE, endMeeting, startPrivateCall, type CallKind } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { siteUrl } from '@/core/email/labEmails';
import { StudioIcon } from './icons';

const roundButton = 'grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-text transition hover:border-tungsten/70 hover:text-tungsten disabled:cursor-not-allowed';

/** The words posted into the chat when a call starts, so the other member can join. */
export const callInvite = (name: string, meetingId: string) => `${name} started a call. Join: ${siteUrl()}/meetings/${meetingId}`;

/**
 * The phone and video buttons in a 1:1 chat (Joey: "Hook them up"). Each starts a private meeting with just this member
 * through the Live module, then posts the invite in the chat with sendMessage. Live's meetings have no audio-only mode,
 * so both buttons start the same room (cameras stay off until each person turns theirs on). While Meetings are switched
 * off in Admin, Live, the buttons stay and say so, and nothing is created.
 */
export function CallButtons({ conversation, onStarted }: { conversation: Conversation; onStarted: (meetingId: string) => void }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const bumpStore = useSession((s) => s.bumpStore);
  const qc = useQueryClient();
  const { data: access } = useQuery({ queryKey: ['call-access', account.id, version], queryFn: () => callAccess(viewer), enabled: Boolean(viewer.member) });
  const [note, setNote] = useState<{ text: string; tier?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const them = conversation.member;
  // An AI guide can't take a call, and nobody can call someone they can't write to.
  if (them.isAi) return null;

  async function call(kind: CallKind) {
    setNote(null);
    if (!conversation.canReply) return;
    const now = access ?? await callAccess(viewer);
    if (!now.on) { setNote({ text: CALLS_OFF_NOTE }); return; }
    if (!now.canCall) { setNote({ text: 'Calls are part of Emerging Storyteller and up.', tier: true }); return; }
    setBusy(true);
    try {
      const started = await startPrivateCall(viewer, them.id, kind);
      if (!started.ok) { setNote({ text: started.errors[0] ?? 'The call couldn’t start.' }); return; }
      const sent = await sendMessage(viewer, them.id, callInvite(viewer.member?.displayName ?? 'A member', started.value));
      if (!sent.ok) {
        // No invite, no call: close the room again so nobody is left waiting in it.
        await endMeeting(viewer, started.value);
        setNote({ text: sent.errors[0] ?? 'The invite couldn’t be sent, so the call was closed.' });
        return;
      }
      bumpStore();
      await qc.invalidateQueries();
      onStarted(started.value);
    } finally {
      setBusy(false);
    }
  }

  const off = !conversation.canReply;
  return (
    <div className="relative flex items-center gap-2">
      <button type="button" className={roundButton} onClick={() => void call('voice')} disabled={off || busy} aria-label={`Call ${them.displayName}`}>
        <StudioIcon name="phone" className="size-[18px]" />
      </button>
      <button type="button" className={roundButton} onClick={() => void call('video')} disabled={off || busy} aria-label={`Video call ${them.displayName}`}>
        <StudioIcon name="video" className="size-[18px]" />
      </button>
      {note && (
        <p role="status" className="absolute right-0 top-full z-10 mt-2 w-64 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs text-text shadow-xl shadow-black/50">
          {note.text}
          {note.tier && <> <Link to="/settings#membership" className="text-tungsten underline-offset-4 hover:underline">See memberships</Link></>}
        </p>
      )}
    </div>
  );
}
