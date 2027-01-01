import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { addToCall, type MessengerCall } from '@/core/messenger';
import { findMessageRecipients, recipientQuery, type RecipientCard } from '@/core/collab';
import { findMentionCandidates, isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { AiBadge, showsAiTag, Avatar } from '@/design-system';

/**
 * "Add people" (MSG-003): a panel over the call window, so the call carries on behind it. Search members, pick one or more,
 * and ring them all at once. It uses the New message search; the data service decides who can really be added, and says only
 * who couldn't be, never why.
 */
type Found = Pick<RecipientCard, 'id' | 'handle' | 'displayName' | 'avatar'> & { isAi?: boolean; aiTagOff?: boolean; isDemo?: boolean; canMessage?: boolean };

export function AddPeople({ call, me, onClose, onAdded }: { call: MessengerCall; me: string; onClose: () => void; onAdded: (call: MessengerCall, notAdded: string[]) => void }) {
  const { t } = useT('support');
  const { t: tc } = useT('collab');
  const { viewer } = useViewer();
  const [query, setQuery] = useState('');
  const [settled, setSettled] = useState('');
  const [picked, setPicked] = useState<Found[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const ids = { title: useId(), left: useId() };
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => { const i = setTimeout(() => setSettled(query), 250); return () => clearTimeout(i); }, [query]);
  const findOn = isModuleOn('message_member_search');
  const clean = (q: string) => (findOn ? recipientQuery(q) : q.trim());
  const term = clean(settled);
  const { data = [], isFetching } = useQuery<Found[]>({
    queryKey: ['call-add-search', findOn, term.toLowerCase(), me],
    queryFn: () => (findOn ? findMessageRecipients(viewer, term) : findMentionCandidates(viewer, term)),
    enabled: term.length > 0,
  });
  const here = new Set(call.people?.map((p) => p.id) ?? [me, call.other.id]);
  const max = call.maxPeople ?? here.size;
  const left = Math.max(0, max - here.size - picked.length);
  const results = data.filter((m) => m.id !== me && (!m.isAi || (findOn && m.isDemo)) && !here.has(m.id)).slice(0, 12);
  const isPicked = (id: string) => picked.some((p) => p.id === id);
  const toggle = (m: Found) => setPicked((l) => (l.some((p) => p.id === m.id) ? l.filter((p) => p.id !== m.id) : left > 0 ? [...l, m] : l));
  const waiting = clean(query).length > 0 && (isFetching || clean(query) !== term);
  const ring = async () => {
    if (!picked.length || busy) return;
    setBusy(true); setError('');
    const r = await addToCall(viewer, call.id, picked.map((p) => p.id));
    setBusy(false);
    if (!r.ok) { setError(r.errors[0] ?? ''); return; }
    onAdded(r.value.call, picked.filter((p) => r.value.notAdded.includes(p.id)).map((p) => p.displayName));
  };
  return (
    <div role="dialog" aria-modal="false" aria-labelledby={ids.title} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      className="absolute inset-x-0 bottom-0 top-7 z-20 flex flex-col gap-2 bg-[#141416] px-3 pb-3 pt-2 text-start">
      <div className="flex items-center justify-between gap-2">
        <h2 id={ids.title} className="min-w-0 text-sm font-semibold">{t('Calls.addTitle')}</h2>
        <button type="button" onClick={onClose} className="shrink-0 rounded-full border border-white/30 px-3 py-1.5 text-xs hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten">{t('Calls.addClose')}</button>
      </div>
      {/* 16px text, so a phone doesn't zoom the page in on it. */}
      <input ref={field} type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('Calls.addSearch')} placeholder={t('Calls.addSearch')} aria-describedby={ids.left} autoComplete="off" spellCheck={false}
        className="w-full rounded-lg border border-white/30 bg-black/40 px-3 py-2 text-base text-white placeholder:text-white/60 focus-visible:outline-2 focus-visible:outline-tungsten" />
      {picked.length > 0 && (
        <ul aria-label={t('Calls.addChosen')} className="flex max-h-16 shrink-0 flex-wrap gap-1.5 overflow-y-auto">
          {picked.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => toggle(p)} aria-label={t('Calls.addRemove', { name: p.displayName })} className="flex max-w-44 items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-tungsten">
                <span className="truncate">{p.displayName}</span><span aria-hidden>×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {clean(query) && results.length > 0
          ? <ul aria-label={t('Calls.addSearch')} className="flex flex-col">
              {results.map((m) => {
                const closed = m.canMessage === false;
                const off = closed || (left === 0 && !isPicked(m.id));
                return (
                  <li key={m.id}>
                    <label className={clsx('flex min-h-12 items-center gap-3 rounded-lg px-1.5 py-1.5', off ? 'opacity-60' : 'cursor-pointer hover:bg-white/10')}>
                      <Avatar member={{ ...m }} size="sm" shape="round" liveAs={null} onlineDot={false} className="!rounded-full" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{m.displayName}{showsAiTag(m) && <AiBadge />}</span>
                        <span className="block truncate text-xs text-white/65">{closed ? tc('NewMessage.notTakingShort') : <bdi dir="ltr">@{m.handle}</bdi>}</span>
                      </span>
                      <input type="checkbox" checked={isPicked(m.id)} disabled={off} onChange={() => toggle(m)} className="size-5 shrink-0 accent-[#fcc01a]" />
                    </label>
                  </li>
                );
              })}
            </ul>
          : <p role="status" className="px-1 py-2 text-xs text-white/70">{!clean(query) ? t('Calls.addHint') : waiting ? t('Calls.addSearching') : t('Calls.addNone')}</p>}
      </div>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      <p id={ids.left} className="text-xs text-white/70">{here.size >= max ? t('Calls.addFull', { max }) : t('Calls.addLeft', { count: left })}</p>
      <button type="button" onClick={() => void ring()} disabled={!picked.length || busy}
        className="min-h-11 shrink-0 rounded-lg bg-[#fcc01a] px-4 text-sm font-semibold text-[#0b0b0d] transition hover:brightness-110 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
        {busy ? t('Calls.adding') : picked.length ? t('Calls.addRing', { count: picked.length }) : t('Calls.addNobody')}
      </button>
    </div>
  );
}
