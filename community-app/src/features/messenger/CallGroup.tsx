import clsx from 'clsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CallPerson } from '@/core/messenger';
import { useT } from '@/core/i18n';
import { Avatar } from '@/design-system';
import { CallVideo } from './CallVideo';
import { CallIcon } from './CallIcon';

/**
 * Everyone in a group call (MSG-003): pictures in a grid that fits the window for any number of people, or photos and names
 * on a voice call. Each place has its name, whether they are muted, and "Calling…" while they are being rung.
 */
const GAP = 6;
/** Below this a face is too small: the grid scrolls instead. */
const LEAST = { width: 96, height: 84 };

/** How many places go side by side, so that each is as large as it can be, and how large each place is. */
export function gridFor(count: number, width: number, height: number): { columns: number; width: number; height: number } {
  let best = { columns: 1, width: 0, height: 0 };
  let score = -1;
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(count / columns);
    const w = Math.floor((width - GAP * (columns - 1)) / columns);
    const h = Math.floor((height - GAP * (rows - 1)) / rows);
    if (w < LEAST.width && columns > 1) break;
    // The largest 4:3 picture that fits the place: a long thin place scores badly either way.
    const fit = Math.min(w, (Math.max(h, LEAST.height) * 4) / 3) * (h < LEAST.height ? 0.5 + h / LEAST.height / 2 : 1);
    if (fit > score) { score = fit; best = { columns, width: w, height: Math.max(h, LEAST.height) }; }
  }
  return best;
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A pixel less: the browser rounds these, and rounded up, the last place in a row would wrap.
    const measure = () => setSize({ width: el.clientWidth - 1, height: el.clientHeight - 1 });
    measure();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, []);
  return { ref, size };
}

/** Someone's sound, apart from their picture, so it carries on while their camera is off or their place is scrolled away. */
function CallSound({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <audio ref={ref} autoPlay />;
}

interface Props {
  people: CallPerson[];
  me: string;
  streams: Map<string, MediaStream>;
  local: MediaStream | null;
  camera: boolean;
  mic: boolean;
  video: boolean;
  /** Small places in one row, or one column in a wide window, beside a shared screen (MSG-005). */
  strip?: boolean;
}

export function CallGroup({ people, me, streams, local, camera, mic, video, strip = false }: Props) {
  const { t } = useT('support');
  const { ref, size } = useSize();
  // The people talking first, then those being rung, and yourself at the end.
  const rank = (p: CallPerson) => (p.id === me ? 2 : p.state === 'ringing' ? 1 : 0);
  const shown = [...people].sort((a, b) => rank(a) - rank(b));
  const place = strip ? { width: 104, height: 72 } : gridFor(shown.length, size.width, size.height);
  const sounds = [...streams].filter(([id]) => id !== me);
  return (
    <>
      {sounds.map(([id, stream]) => <CallSound key={id} stream={stream} />)}
      <div ref={ref} className={clsx('relative overscroll-contain', strip ? 'mx-1.5 h-[4.75rem] shrink-0 overflow-x-auto overflow-y-hidden @min-[44rem]:h-auto @min-[44rem]:w-[7.5rem] @min-[44rem]:overflow-y-auto @min-[44rem]:overflow-x-hidden' : ['min-h-0 flex-1 overflow-y-auto', video ? 'mx-1.5' : 'mx-3'])}>
        <ul aria-label={t('Calls.peopleList')} className={clsx('flex items-center', strip ? 'mx-auto w-max @min-[44rem]:min-h-full @min-[44rem]:w-auto @min-[44rem]:flex-col @min-[44rem]:justify-center' : 'min-h-full flex-wrap content-center justify-center', !video && 'gap-x-3 gap-y-4 py-2')} style={video ? { gap: GAP } : undefined}>
          {shown.map((p) => {
            const mine = p.id === me;
            const name = mine ? t('Calls.you') : p.displayName;
            const muted = mine ? !mic : p.muted;
            const ringing = p.state === 'ringing';
            const stream = mine ? local : streams.get(p.id) ?? null;
            const picture = video && !ringing && stream && (mine ? camera : !p.cameraOff) ? stream : null;
            const words = [name, ringing ? t('Calls.ringing') : muted ? t('Calls.muted') : ''].filter(Boolean).join(', ');
            if (!video) {
              return (
                <li key={p.id} aria-label={words} className="flex w-[5.75rem] flex-col items-center gap-1.5 text-center">
                  <span className="relative">
                    <Avatar member={{ ...p }} size="lg" shape="round" liveAs={null} onlineDot={false} className={clsx('!rounded-full', ringing && 'opacity-50')} />
                    {muted && !ringing && <span className="absolute -bottom-1 -right-1 grid size-6 place-items-center rounded-full bg-red-600"><CallIcon name="mic" off className="size-3.5" /></span>}
                  </span>
                  <span aria-hidden className="line-clamp-2 max-w-full break-words text-xs leading-tight">{name}</span>
                  {ringing && <span aria-hidden className="text-[11px] text-white/70">{t('Calls.ringing')}</span>}
                </li>
              );
            }
            return (
              <li key={p.id} aria-label={words} data-testid="call-person" className="relative grid place-items-center overflow-hidden rounded-lg bg-white/[0.07]" style={{ width: place.width, height: place.height }}>
                {picture
                  ? <CallVideo stream={picture} muted label={mine ? t('Calls.yourCamera') : t('Calls.them', { name })} className={clsx('absolute inset-0 size-full', mine && '-scale-x-100')} />
                  : <Avatar member={{ ...p }} size="lg" shape="round" liveAs={null} onlineDot={false} className={clsx('!rounded-full', place.height < 120 && '!size-11 mb-4', ringing && 'opacity-50')} />}
                <span aria-hidden className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] leading-snug">
                  {muted && !ringing && <CallIcon name="mic" off className="size-3 shrink-0 text-red-300" />}
                  <span className="truncate">{ringing ? `${name} · ${t('Calls.ringing')}` : name}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
