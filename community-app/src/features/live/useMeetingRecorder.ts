import { useEffect, useRef, useState } from 'react';
import { recordingType, MeetingRecorder, type RecordSource } from '@/core/live/meetingRecorder';
import type { RealtimeRoom, RecordingNews } from '@/core/live/realtimeRoom';
import { finishRecording, sendPart, startRecording, stopRecording } from '@/core/live/recordings';

export type Outcome = 'saving' | 'saved' | 'nothing' | 'failed';
interface Making { id: string; recorder: MeetingRecorder | null; over: boolean }

/**
 * The host's browser makes the recording of a meeting (REC-001). It starts it once nobody is left to answer (the data service
 * checks again), takes the first picture only when every page shows the REC sign, and stops, sends the rest and finishes it
 * when it is over for any reason. A page that was loaded again can't go on with a recording, so it stops it: what had
 * been sent is kept.
 */
export function useMeetingRecorder(room: React.RefObject<RealtimeRoom | null>, news: RecordingNews | null, sources: (news: RecordingNews) => RecordSource[], onDone: () => void) {
  const making = useRef<Making | null>(null);
  const latest = useRef({ news, sources, onDone });
  latest.current = { news, sources, onDone };
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string[]>([]);

  /** overForMs: how long ago the data service ended it; nothing after that moment is sent. */
  async function finish(overForMs = 0) {
    const m = making.current;
    if (!m || m.over) return;
    m.over = true;
    setOutcome('saving');
    await stopRecording(m.id);
    const whole = m.recorder ? await m.recorder.stop(overForMs) : true;
    const r = await finishRecording(m.id);
    if (making.current === m) making.current = null;
    setOutcome(r.ok ? (r.value.kept ? (whole ? 'saved' : 'failed') : 'nothing') : 'failed');
    latest.current.onDone();
  }

  async function begin(id: string) {
    const type = recordingType();
    if (!type || making.current) return;
    const m: Making = { id, recorder: null, over: false };
    making.current = m;
    setOutcome(null);
    const r = await startRecording(id, type.split(';')[0]!);
    // Someone came in just now or hasn't agreed after all: the next word from the meeting tries again.
    if (!r.ok) { if (making.current === m) making.current = null; return; }
    room.current?.refresh();
  }

  useEffect(() => {
    if (!news?.isHost) return;
    const m = making.current;
    if (news.status === 'over') { if (m?.id === news.id) void finish(news.overForMs); return; }
    if (news.status === 'asking') { if (!news.waitingFor?.length) void begin(news.id); return; }
    if (!m) { making.current = { id: news.id, recorder: null, over: false }; void finish(); return; }
    if (m.id !== news.id || m.recorder || m.over || !news.everyoneTold) return;
    try {
      m.recorder = new MeetingRecorder({
        sources: () => { const n = latest.current.news; return n ? latest.current.sources(n) : []; },
        send: (n, part, last) => sendPart(m.id, n, part, last),
        onFailed: () => { void finish(); },
      }, recordingType()!);
      m.recorder.start();
    } catch (e) { setProblem([e instanceof Error ? e.message : String(e)]); void finish(); }
    // finish and begin only read refs.
  }, [news]);

  // Leaving the page inside the site: the rest is still sent.
  useEffect(() => () => { void finish(); }, []);

  return { finish, outcome, problem };
}
