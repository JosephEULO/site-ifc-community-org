import { useCallback, useEffect, useRef, useState } from 'react';
import { CLIP_BITS, CLIP_LIMITS, clipFormat, type ClipKind, type Recording } from '@/core/collab';

export type RecorderStep = 'idle' | 'starting' | 'recording' | 'review';
export type RecorderProblem = 'unsupported' | 'denied' | 'failed' | 'short' | 'large';

/**
 * Records up to a minute of sound, or of sound and picture, in this browser (messenger_call_messages, MSG-007). Nothing is
 * uploaded here: the finished recording is handed back for its owner to play, record again, send or discard. The camera and
 * microphone are let go the moment recording stops, and when the window closes.
 */
export function useClipRecorder(camera: () => MediaTrackConstraints) {
  const [step, setStep] = useState<RecorderStep>('idle');
  const [problem, setProblem] = useState<RecorderProblem | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [left, setLeft] = useState<number>(CLIP_LIMITS.seconds);
  const [recording, setRecording] = useState<Recording | null>(null);
  /** The take going on now. A stopped or abandoned one can't write into the window any more. */
  const take = useRef<{ recorder: MediaRecorder | null; stream: MediaStream | null; keep: boolean } | null>(null);

  const letGo = useCallback((keep: boolean) => {
    const t = take.current;
    if (!t) return;
    t.keep = keep;
    if (t.recorder && t.recorder.state !== 'inactive') t.recorder.stop();
    if (!keep) take.current = null;
    if (!keep || !t.recorder) t.stream?.getTracks().forEach((x) => x.stop());
  }, []);
  useEffect(() => () => letGo(false), [letGo]);

  const reset = useCallback(() => { letGo(false); setStream(null); setRecording(null); setProblem(null); setLeft(CLIP_LIMITS.seconds); setStep('idle'); }, [letGo]);

  const start = useCallback(async (kind: ClipKind) => {
    letGo(false);
    setRecording(null);
    setLeft(CLIP_LIMITS.seconds);
    const format = clipFormat(kind);
    if (!format || !navigator.mediaDevices?.getUserMedia) { setProblem('unsupported'); setStep('idle'); return; }
    setProblem(null);
    setStep('starting');
    const mine = { recorder: null as MediaRecorder | null, stream: null as MediaStream | null, keep: false };
    take.current = mine;
    const giveUp = (why: RecorderProblem) => { mine.stream?.getTracks().forEach((x) => x.stop()); if (take.current === mine) { take.current = null; setStream(null); setProblem(why); setStep('idle'); } };
    try {
      mine.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' ? { width: { ideal: 1280 }, ...camera() } : false });
    } catch (e) { giveUp((e as Error)?.name === 'NotAllowedError' ? 'denied' : 'failed'); return; }
    if (take.current !== mine) { mine.stream.getTracks().forEach((x) => x.stop()); return; }
    const parts: Blob[] = [];
    let began = 0;
    let clock: ReturnType<typeof setInterval> | undefined;
    const settings = mine.stream.getVideoTracks()[0]?.getSettings();
    try {
      const recorder = new MediaRecorder(mine.stream, { mimeType: format.mimeType, audioBitsPerSecond: CLIP_BITS.audio, ...(kind === 'video' ? { videoBitsPerSecond: CLIP_BITS.video } : {}) });
      mine.recorder = recorder;
      recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      recorder.onstart = () => {
        began = performance.now();
        clock = setInterval(() => {
          const gone = (performance.now() - began) / 1000;
          if (take.current === mine) setLeft(Math.max(0, Math.ceil(CLIP_LIMITS.seconds - gone)));
          if (gone >= CLIP_LIMITS.seconds && recorder.state !== 'inactive') { mine.keep = true; recorder.stop(); }
        }, 200);
      };
      recorder.onerror = () => { clearInterval(clock); giveUp('failed'); };
      recorder.onstop = () => {
        clearInterval(clock);
        mine.stream?.getTracks().forEach((x) => x.stop());
        if (take.current !== mine) return;
        take.current = null;
        setStream(null);
        const ms = began ? Math.min(CLIP_LIMITS.seconds * 1000, Math.round(performance.now() - began)) : 0;
        const blob = new Blob(parts, { type: format.mimeType.split(';')[0] });
        if (ms < 500 || !blob.size) { setProblem('short'); setStep('idle'); return; }
        if (blob.size > CLIP_LIMITS.bytes[kind]) { setProblem('large'); setStep('idle'); return; }
        setRecording({ kind, blob, ext: format.ext, ms, width: settings?.width ?? null, height: settings?.height ?? null });
        setStep('review');
      };
      recorder.start(1000);
      setStream(mine.stream);
      setStep('recording');
    } catch { giveUp('failed'); }
  }, [camera, letGo]);

  /** The picture's real shape, once the browser shows it (a phone's settings may say it sideways). */
  const setShape = useCallback((width: number, height: number) => {
    if (width && height) setRecording((r) => (r && r.kind === 'video' && (r.width !== width || r.height !== height) ? { ...r, width, height } : r));
  }, []);

  return { step, problem, stream, left, recording, start, stop: useCallback(() => letGo(true), [letGo]), reset, setShape };
}
