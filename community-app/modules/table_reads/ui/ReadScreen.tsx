/**
 * One table read (table_reads), at /table-reads/:eventId: the script, the characters and who reads them. Members ask for
 * a character; the host confirms or declines and edits the read. The sides show only to the host and confirmed readers
 * (the data service sends them to nobody else). Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, fmtDateTime, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { tableReadsApi, type Detail, type Draft, type Result, type Role, type RoleDraft, type TableReadsApi } from '../client/api';

const NS = moduleNamespace('table_reads');
const tap = 'min-h-11';
const field = 'min-h-11 w-full border border-line bg-surface px-3 text-sm text-text';

export default function ReadScreen({ api = tableReadsApi, eventId: given }: { api?: TableReadsApi; eventId?: string }) {
  const { t } = useT(NS);
  const params = useParams();
  const eventId = given ?? params.eventId ?? '';
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<Detail | null | undefined>(undefined);
  const [errors, setErrors] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => setData(await api.one(eventId)), [api, eventId]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);
  const apply = (r: Result) => { if (r.ok) { setData(r.detail); setErrors([]); setEditing(false); } else setErrors(r.errors); };

  const back = <p className="mb-4 text-sm"><Link to="/table-reads" className={`${tap} inline-flex items-center text-muted hover:text-text`}>{t('read.back')}</Link></p>;
  if (!signedIn) {
    return <>{back}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  if (data === undefined) return <>{back}<Skeleton className="h-64" /></>;
  if (data === null) return <>{back}<EmptyState title={t('read.missing')}>{t('read.missingBody')}</EmptyState></>;
  const { event, read } = data;
  const when = `${fmtDateTime(event.starts_at)} · ${event.online ? t('list.online') : event.location}`;
  const errorList = errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>;

  if (!read || editing) {
    return (
      <>
        {back}
        <PageHeader eyebrow={when} title={read ? t('edit.title') : t('edit.make', { title: event.title })}>{t('edit.intro')}</PageHeader>
        <Editor detail={data} onSave={async (d) => apply(await api.save(eventId, d))} onCancel={read ? () => setEditing(false) : undefined} />
        {errorList}
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeader eyebrow={when} title={read.script_title}
        actions={data.can_edit ? <Button variant="secondary" className={tap} onClick={() => setEditing(true)}>{t('read.edit')}</Button> : undefined}>
        {t('list.event', { title: event.title, host: read.host?.display_name ?? '' })}
      </PageHeader>
      <div className="space-y-6">
        {event.status === 'cancelled' && <p role="note" className="text-sm text-danger">{t('read.cancelled')}</p>}
        {read.about && <p className="whitespace-pre-line break-words">{read.about}</p>}
        <Sides read={read} host={data.can_edit} reading={Boolean(data.reading)} />
        {errorList}
        <section aria-labelledby="tr-roles">
          <h2 id="tr-roles" className="mb-3 font-display text-xl">{t('read.roles')}</h2>
          <ul className="space-y-3">
            {(data.roles ?? []).map((role) => (
              <li key={role.id}>
                <RoleCard role={role} host={data.can_edit}
                  onAsk={async (note) => apply(await api.signup(eventId, role.id, { note }))}
                  onWithdraw={async () => apply(await api.signup(eventId, role.id, { withdraw: true }))}
                  onDecide={async (member, decision) => apply(await api.decide(eventId, role.id, member, decision))} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

function Sides({ read, host, reading }: { read: NonNullable<Detail['read']>; host: boolean; reading: boolean }) {
  const { t } = useT(NS);
  if (!read.sides_shared) return host ? <p className="text-sm text-muted">{t('sides.noneYet')}</p> : null;
  if (read.sides === null && read.sides_link === null) return <p className="text-sm text-muted">{t('sides.private')}</p>;
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-display text-lg">{t('sides.title')}</h2>
      <p className="mb-2 text-xs text-muted">{host ? t('sides.hostNote') : reading ? t('sides.readerNote') : ''}</p>
      {read.sides_link && <p className="mb-2"><a href={read.sides_link} target="_blank" rel="noopener noreferrer" className={`${tap} inline-flex items-center text-tungsten underline`}>{t('sides.open')}</a></p>}
      {read.sides && <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-sm">{read.sides}</pre>}
    </Card>
  );
}

function RoleCard({ role, host, onAsk, onWithdraw, onDecide }: {
  role: Role; host: boolean; onAsk: (note: string) => void; onWithdraw: () => void; onDecide: (member: string, d: 'confirm' | 'decline' | 'reset') => void;
}) {
  const { t } = useT(NS);
  const id = useId();
  const [note, setNote] = useState('');
  const full = role.readers.length >= role.seats;
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="break-words font-medium">{role.name}</h3>
        <span className="text-xs text-muted">{t('role.seats', { filled: role.readers.length, seats: role.seats })}</span>
      </div>
      {role.about && <p className="break-words text-sm text-muted">{role.about}</p>}
      {role.readers.length > 0 && (
        <p className="mt-2 text-sm">{t('role.readBy')}{' '}
          {role.readers.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/members/${p.handle}`} className="hover:text-tungsten">{p.display_name}</Link></span>)}
        </p>
      )}
      {!host && (
        <div className="mt-3">
          {role.mine === 'confirmed' && <p className="text-sm text-tungsten">{t('role.youRead')}</p>}
          {role.mine === 'declined' && <p className="text-sm text-muted">{t('role.declined')}</p>}
          {role.mine === 'asked' && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm">{t('role.asked')}</p>
              <Button variant="secondary" className={tap} onClick={onWithdraw}>{t('role.withdraw')}</Button>
            </div>
          )}
          {role.mine === null && !full && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); onAsk(note); }}>
              <label htmlFor={`${id}-note`} className="min-w-0 flex-1 text-sm">{t('role.note')}
                <input id={`${id}-note`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
              </label>
              <Button type="submit" className={tap}>{t('role.ask')}</Button>
            </form>
          )}
          {role.mine === null && full && <p className="text-sm text-muted">{t('role.full')}</p>}
        </div>
      )}
      {host && role.asks && role.asks.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label={t('role.asks', { name: role.name })}>
          {role.asks.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border border-line px-3 py-2">
              <span className="min-w-0 break-words text-sm"><Link to={`/members/${a.handle}`} className="font-medium hover:text-tungsten">{a.display_name}</Link>{a.note && <span className="ms-2 text-muted">{a.note}</span>}</span>
              <span className="flex gap-2">
                <Button className={tap} disabled={full} onClick={() => onDecide(a.id, 'confirm')}>{t('role.confirm')}</Button>
                <Button variant="secondary" className={tap} onClick={() => onDecide(a.id, 'decline')}>{t('role.decline')}</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {host && role.readers.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {role.readers.map((p) => (
            <li key={p.id}><Button variant="secondary" className={tap} onClick={() => onDecide(p.id, 'reset')}>{t('role.undo', { name: p.display_name })}</Button></li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Editor({ detail, onSave, onCancel }: { detail: Detail; onSave: (d: Draft) => void; onCancel?: () => void }) {
  const { t } = useT(NS);
  const id = useId();
  const [script, setScript] = useState(detail.read?.script_title ?? '');
  const [about, setAbout] = useState(detail.read?.about ?? '');
  const [sides, setSides] = useState(detail.read?.sides ?? '');
  const [link, setLink] = useState(detail.read?.sides_link ?? '');
  const [roles, setRoles] = useState<RoleDraft[]>(detail.roles?.map((r) => ({ id: r.id, name: r.name, about: r.about, seats: r.seats })) ?? [{ name: '', about: '', seats: 1 }]);
  const setRole = (i: number, patch: Partial<RoleDraft>) => setRoles(roles.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ script_title: script, about, sides, sides_link: link, roles }); }}>
      <label className="block text-sm" htmlFor={`${id}-script`}>{t('edit.script')}
        <input id={`${id}-script`} required maxLength={120} value={script} onChange={(e) => setScript(e.target.value)} className={field} />
      </label>
      <label className="block text-sm" htmlFor={`${id}-about`}>{t('edit.about')}
        <textarea id={`${id}-about`} maxLength={1000} rows={3} value={about} onChange={(e) => setAbout(e.target.value)} className={`${field} py-2`} />
      </label>
      <fieldset className="space-y-3">
        <legend className="font-display text-lg">{t('edit.roles')}</legend>
        {roles.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="grid gap-2 border border-line p-3 sm:grid-cols-[2fr_3fr_auto_auto] sm:items-end">
            <label className="text-sm" htmlFor={`${id}-r${i}-name`}>{t('edit.roleName')}
              <input id={`${id}-r${i}-name`} required maxLength={60} value={r.name} onChange={(e) => setRole(i, { name: e.target.value })} className={field} />
            </label>
            <label className="text-sm" htmlFor={`${id}-r${i}-about`}>{t('edit.roleAbout')}
              <input id={`${id}-r${i}-about`} maxLength={300} value={r.about} onChange={(e) => setRole(i, { about: e.target.value })} className={field} />
            </label>
            <label className="text-sm" htmlFor={`${id}-r${i}-seats`}>{t('edit.seats')}
              <input id={`${id}-r${i}-seats`} type="number" min={1} max={10} value={r.seats} onChange={(e) => setRole(i, { seats: Number(e.target.value) || 1 })} className={`${field} w-24`} />
            </label>
            <Button type="button" variant="secondary" className={tap} disabled={roles.length === 1} onClick={() => setRoles(roles.filter((_, k) => k !== i))}>{t('edit.removeRole')}</Button>
          </div>
        ))}
        <Button type="button" variant="secondary" className={tap} onClick={() => setRoles([...roles, { name: '', about: '', seats: 1 }])}>{t('edit.addRole')}</Button>
      </fieldset>
      <label className="block text-sm" htmlFor={`${id}-sides`}>{t('edit.sides')}
        <textarea id={`${id}-sides`} maxLength={20000} rows={6} value={sides} onChange={(e) => setSides(e.target.value)} className={`${field} py-2 font-mono`} />
      </label>
      <label className="block text-sm" htmlFor={`${id}-link`}>{t('edit.sidesLink')}
        <input id={`${id}-link`} type="url" maxLength={300} value={link} onChange={(e) => setLink(e.target.value)} className={field} />
      </label>
      <p className="text-xs text-muted">{t('edit.privacy')}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={tap}>{t('edit.save')}</Button>
        {onCancel && <Button type="button" variant="secondary" className={tap} onClick={onCancel}>{t('edit.cancel')}</Button>}
      </div>
    </form>
  );
}
