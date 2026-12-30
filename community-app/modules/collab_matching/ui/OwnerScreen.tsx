import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, moduleNamespace, useT } from '@/core/public';
import * as realApi from '../client/api';
import type { Helper, RoleOption, Welcome } from '../client/api';
import { INPUT } from './styles';

type Api = typeof realApi;
const NS = moduleNamespace('collab_matching');
const MAX_ROLES = 8;

/**
 * /beginners-welcome/project/:id: the owner marks their project Beginners welcome, picks the roles they'd teach and
 * writes a note, and sees the offers that came from here. Accept and Decline answer the ordinary join request, so the
 * member joins the team exactly as with any request.
 */
export default function OwnerScreen({ api = realApi, projectId }: { api?: Api; projectId?: string }) {
  const { t } = useT(NS);
  const params = useParams();
  const id = projectId ?? params.id ?? '';
  const [state, setState] = useState<Welcome | null | undefined>(undefined);
  const [on, setOn] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [allRoles, setAllRoles] = useState<RoleOption[]>([]);
  const [search, setSearch] = useState('');
  const [offers, setOffers] = useState<Helper[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const loadOffers = useCallback(async () => {
    const r = await api.helpers(id);
    if (r.ok) setOffers(r.value);
  }, [api, id]);

  useEffect(() => {
    let live = true;
    void api.getWelcome(id).then((r) => {
      if (!live) return;
      if (!r.ok) { setState(null); return; }
      setState(r.value); setOn(r.value.welcome); setPicked(r.value.learnRoles.map((x) => x.id)); setNote(r.value.note);
      if (r.value.canEdit) void loadOffers();
    });
    void api.roles().then((r) => { if (live && r.ok) setAllRoles(r.value); });
    return () => { live = false; };
  }, [api, id, loadOffers]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const chosen = allRoles.filter((r) => picked.includes(r.id));
    const rest = allRoles.filter((r) => !picked.includes(r.id) && (!q || r.label.toLowerCase().includes(q))).slice(0, 24);
    return [...chosen, ...rest];
  }, [allRoles, picked, search]);

  const toggle = (roleId: string) => {
    setMessage(null);
    setPicked((p) => (p.includes(roleId) ? p.filter((x) => x !== roleId) : p.length >= MAX_ROLES ? p : [...p, roleId]));
    if (!picked.includes(roleId) && picked.length >= MAX_ROLES) setMessage({ ok: false, text: t('owner.tooMany') });
  };

  const save = async () => {
    setBusy(true); setMessage(null);
    const r = await api.setWelcome(id, { on, learnRoles: picked, note: note.trim() });
    setBusy(false);
    setMessage(r.ok ? { ok: true, text: t('owner.saved') } : { ok: false, text: r.error.errors[0] ?? t('screen.failed') });
  };

  const answer = async (requestId: string, accept: boolean) => {
    const r = await api.answerRequest(requestId, accept);
    if (r.ok) await loadOffers(); else setMessage({ ok: false, text: r.error.errors[0] ?? t('screen.failed') });
  };

  const back = <ButtonLink to="/beginners-welcome" size="sm" variant="ghost">{t('owner.back')}</ButtonLink>;
  if (state === undefined) return <Skeleton className="h-80" />;
  if (state === null) return <EmptyState page title={t('screen.failed')} action={back} />;
  if (!state.canEdit) return <EmptyState page title={t('owner.notYours')} action={back} />;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={t('screen.eyebrow')} title={t('owner.title')} actions={back} />
      <Card className="flex flex-col gap-5 p-5">
        <label className="flex items-center gap-3">
          <input type="checkbox" className="size-5 accent-[var(--color-tungsten)]" checked={on} onChange={(e) => { setOn(e.target.checked); setMessage(null); }} />
          <span>{t('owner.toggle')}</span>
        </label>
        {on && (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 font-semibold">{t('owner.roles')}</legend>
              <p className="text-sm text-muted">{t('owner.rolesHint')}</p>
              <input className={INPUT} placeholder={t('owner.searchRoles')} aria-label={t('owner.searchRoles')} value={search} onChange={(e) => setSearch(e.target.value)} />
              <ul className="flex flex-wrap gap-2">
                {shown.map((r) => (
                  <li key={r.id}>
                    <label className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${picked.includes(r.id) ? 'border-tungsten text-tungsten' : 'border-line'}`}>
                      <input type="checkbox" className="sr-only" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} />
                      {r.label}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <label className="flex flex-col gap-1 text-sm">
              {t('owner.note')}
              <textarea className={`${INPUT} min-h-20`} maxLength={280} value={note} placeholder={t('owner.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
            </label>
          </>
        )}
        {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-tungsten' : 'text-sm text-danger'}>{message.text}</p>}
        <div><Button onClick={() => void save()} disabled={busy}>{busy ? t('owner.saving') : t('owner.save')}</Button></div>
      </Card>

      <section aria-labelledby="cm-offers" className="flex flex-col gap-3">
        <h2 id="cm-offers" className="font-display text-2xl">{t('owner.offers')}</h2>
        {offers.length === 0 ? <p className="text-sm text-muted">{t('owner.offersEmpty')}</p> : (
          <ul className="flex flex-col gap-3">
            {offers.map((o) => (
              <Card as="li" key={o.requestId} className="flex min-w-0 flex-col gap-2 p-4">
                <p className="break-words"><strong>{o.member.displayName}</strong> <span className="text-sm text-muted">@{o.member.handle} · {o.role}</span></p>
                <p className="break-words text-sm">{o.message}</p>
                <p className="text-sm text-muted">{t(`owner.status_${['pending', 'accepted', 'declined', 'withdrawn'].includes(o.status) ? o.status : 'pending'}`)}</p>
                {o.status === 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void answer(o.requestId, true)}>{t('owner.accept')}</Button>
                    <Button size="sm" variant="secondary" onClick={() => void answer(o.requestId, false)}>{t('owner.decline')}</Button>
                  </div>
                )}
              </Card>
            ))}
          </ul>
        )}
        <div><ButtonLink to={`/projects/${id}`} size="sm" variant="ghost">{t('owner.openProject')}</ButtonLink></div>
      </section>
    </div>
  );
}
