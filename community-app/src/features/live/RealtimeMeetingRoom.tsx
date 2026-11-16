import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { endMeeting, RealtimeRoom, realtimeCall, type Meeting } from '@/core/live';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, Icon } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/** One video, kept playing as its stream changes. Others' tiles play sound; your own is muted so you don't hear yourself. */
function Tile({ stream, label, mine }: { stream: MediaStream; label: string; mine?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return (
    <figure className="relative overflow-hidden bg-black">
      <video ref={ref} autoPlay playsInline muted={mine} className="aspect-video w-full object-cover" />
      <figcaption className="absolute bottom-1 left-1 bg-black/60 px-1.5 py-0.5 text-xs text-white">{label}</figcaption>
    </figure>
  );
}

type Phase = 'out' | 'joining' | 'in' | 'left';

/**
 * A meeting on Cloudflare Realtime (Admin, Live picks the provider; the module is in Admin, Modules). You join seeing and
 * hearing everyone; your camera and microphone stay off until you turn them on.
 */
export function RealtimeMeetingRoom({ meeting, canRun }: { meeting: Meeting; canRun: boolean }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const room = useRef<RealtimeRoom | null>(null);
  const [phase, setPhase] = useState<Phase>('out');
  const [note, setNote] = useState('');
  const [peers, setPeers] = useState<Map<string, MediaStream>>(new Map());
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [camera, setCamera] = useState(false);
  const [mic, setMic] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const end = useAdminMutation(async () => { await room.current?.leave(); room.current = null; return endMeeting(viewer, meeting.id); }, () => { setPhase('left'); setNote('You ended the meeting for everyone.'); });

  useEffect(() => () => { void room.current?.leave(); }, []);

  async function join() {
    setError(null);
    setPhase('joining');
    const r = new RealtimeRoom(meeting.id, { call: realtimeCall }, {
      onPeers: (streams, who) => { setPeers(streams); setNames(who); },
      onStopped: (reason) => { room.current = null; setCamera(false); setPhase('left'); setNote(reason); },
    });
    try {
      await r.join();
      room.current = r;
      setPhase('in');
      void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    } catch (e) {
      await r.leave();
      setError(e instanceof Error ? e.message : 'The meeting can’t be joined right now.');
      setPhase('out');
    }
  }

  async function toggleCamera() {
    setError(null);
    try { await room.current?.setCamera(!camera); setCamera(!camera); }
    catch (e) { setError(e instanceof Error && e.name === 'NotAllowedError' ? 'Allow the camera and microphone to be seen and heard.' : e instanceof Error ? e.message : 'The camera couldn’t start.'); }
  }

  function toggleMic() { room.current?.setMicrophone(!mic); setMic(!mic); }

  async function leave() {
    await room.current?.leave();
    room.current = null;
    setCamera(false);
    setPeers(new Map());
    void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
    setPhase('left');
    setNote('You left the meeting.');
  }

  const mine = room.current?.localStream();
  return (
    <section aria-label="Meeting video" className="flex flex-col gap-3">
      {phase === 'in' ? (
        <div className="grid min-h-64 grid-cols-1 gap-2 bg-black p-2 sm:grid-cols-2 lg:grid-cols-3">
          {camera && mine && <Tile stream={mine} label="You" mine />}
          {[...peers].map(([id, stream]) => <Tile key={id} stream={stream} label={names.get(id) ?? 'A member'} />)}
          {peers.size === 0 && !camera && <p className="col-span-full self-center p-6 text-center text-sm text-white/70" role="status">You’re in. No one else is on video yet.</p>}
        </div>
      ) : (
        <Card className="grid aspect-video place-items-center bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center">
          <span className="flex flex-col items-center gap-3">
            <Icon name="film" className="size-8 text-muted" />
            <span className="font-display text-xl">{phase === 'left' ? 'Meeting' : 'Join on video'}</span>
            <span className="max-w-sm text-sm text-muted" role="status">
              {phase === 'left' ? note : phase === 'joining' ? 'Joining…' : 'Your camera and microphone stay off until you turn them on. Only people who can see this Space can join.'}
            </span>
            <Button type="button" onClick={() => void join()} disabled={phase === 'joining'}>{phase === 'left' ? 'Join again' : 'Join meeting'}</Button>
          </span>
        </Card>
      )}
      {phase === 'in' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void toggleCamera()}>{camera ? 'Turn camera off' : 'Turn camera on'}</Button>
          {camera && <Button type="button" variant="secondary" onClick={toggleMic} aria-pressed={!mic}>{mic ? 'Mute' : 'Unmute'}</Button>}
          <Button type="button" variant="secondary" onClick={() => void leave()}>Leave</Button>
          {canRun && <Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>End for everyone</Button>}
          <span className="text-sm text-muted" role="status">{peers.size + 1} in the call</span>
        </div>
      )}
      {canRun && phase !== 'in' && <div><Button type="button" variant="ghost" onClick={() => end.run(undefined)} disabled={end.pending}>End meeting</Button></div>}
      {error && <Errors errors={[error]} />}
      <Errors errors={end.errors} />
    </section>
  );
}
