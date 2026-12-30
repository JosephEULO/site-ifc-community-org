import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import * as realApi from '../client/api';
import { INPUT } from './styles';
import type { ForMe, MyProject, ProjectList, RoleOption, WelcomeProject } from '../client/api';

type Api = typeof realApi;
const NS = moduleNamespace('collab_matching');

/** One project: what it is, who leads it, what they'd teach, why it was picked, and the "I'd like to help" button. */
export function ProjectCard({ project, canOffer, api }: { project: WelcomeProject; canOffer: boolean; api: Api }) {
  const { t } = useT(NS);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleId, setRoleId] = useState(project.learnRoles[0]?.id ?? '');
  const [message, setMessage] = useState(() => t('offer.messageDefault'));
  const asked = project.asked || sent;

  const send = async () => {
    if ([...message.trim()].length < 10) { setError(t('offer.tooShort')); return; }
    setBusy(true); setError(null);
    const role = project.learnRoles.find((r) => r.id === roleId);
    const r = await api.offerHelp(project.id, { roleId: role?.id, role: role?.label ?? t('screen.anyRole'), message: message.trim() });
    setBusy(false);
    if (r.ok) { setSent(true); setOpen(false); } else setError(r.error.errors[0] ?? t('screen.failed'));
  };

  return (
    <Card as="li" className="flex min-w-0 flex-col gap-3 p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-words font-display text-xl">
          <Link to={`/projects/${project.id}`} className="hover:text-tungsten">{project.title}</Link>
        </h3>
        {project.why && (
          <ul className="flex flex-wrap gap-1.5" aria-label={t('screen.forYou')}>
            {project.why.roles.length > 0 && <li className="label-caps rounded-full border border-tungsten/50 px-2 py-0.5 text-xs text-tungsten">{t('screen.whyRoles')}</li>}
            {project.why.near && <li className="label-caps rounded-full border border-tungsten/50 px-2 py-0.5 text-xs text-tungsten">{t('screen.whyNear')}</li>}
            {project.why.newThisWeek && <li className="label-caps rounded-full border border-line px-2 py-0.5 text-xs text-muted">{t('screen.whyNew')}</li>}
          </ul>
        )}
      </div>
      <p className="text-sm text-muted">
        {t('screen.byOwner', { name: project.owner.displayName })}
        {project.location && <> · {project.location}</>}
      </p>
      {project.summary && <p className="break-words text-sm">{project.summary}</p>}
      <p className="text-sm">
        <span className="label-caps text-xs text-muted">{t('screen.teaches')}: </span>
        {project.learnRoles.length ? project.learnRoles.map((r) => r.label).join(', ') : t('screen.teachesAny')}
      </p>
      {project.note && <blockquote className="break-words border-l-2 border-tungsten/50 pl-3 text-sm italic">{project.note}</blockquote>}

      <div className="flex flex-wrap items-center gap-2">
        {project.mine ? <span className="text-sm text-muted">{t('screen.yours')}</span>
          : project.onTeam ? <span className="text-sm text-muted">{t('screen.onTeam')}</span>
          : asked ? <span className="text-sm text-tungsten" role="status">{sent ? t('offer.sent') : t('screen.asked')}</span>
          : canOffer && !open ? <Button onClick={() => setOpen(true)}>{t('screen.help')}</Button>
          : null}
        <ButtonLink to={`/projects/${project.id}`} variant="ghost">{t('screen.view')}</ButtonLink>
      </div>

      {open && !asked && (
        <form className="flex flex-col gap-3 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); void send(); }} aria-label={t('offer.title', { title: project.title })}>
          {project.learnRoles.length > 0 && (
            <label className="flex flex-col gap-1 text-sm">
              {t('offer.role')}
              <select className={INPUT} value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                {project.learnRoles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            {t('offer.message')}
            <textarea className={`${INPUT} min-h-24`} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy ? t('offer.sending') : t('offer.send')}</Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>{t('offer.cancel')}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** The owner's own open projects, each with its Beginners welcome state and a link to manage it. */
function MyProjects({ projects }: { projects: MyProject[] }) {
  const { t } = useT(NS);
  if (!projects.length) return null;
  return (
    <section aria-labelledby="cm-mine" className="flex flex-col gap-3">
      <h2 id="cm-mine" className="font-display text-2xl">{t('mine.title')}</h2>
      <p className="text-sm text-muted">{t('mine.intro')}</p>
      <ul className="flex flex-col gap-2">
        {projects.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-line py-2">
            <span className="min-w-0 break-words">
              {p.title}{' '}
              <span className={p.welcome ? 'text-sm text-tungsten' : 'text-sm text-muted'}>· {p.welcome ? t('mine.on') : t('mine.off')}</span>
              {p.waiting > 0 && <span className="text-sm text-tungsten"> · {t('mine.waiting', { count: p.waiting })}</span>}
            </span>
            <ButtonLink to={`/beginners-welcome/project/${p.id}`} variant="secondary">{t('mine.manage')}</ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * collab_matching's page, /beginners-welcome: "Projects that welcome you" (picked by the roles and place on the member's
 * profile), every Beginners welcome project with a role and place filter, and the member's own projects to mark. Below
 * the level (KitScreen shows the look-only note) the list is a preview and nobody can offer.
 */
export default function Screen({ api = realApi, signedIn }: { api?: Api; signedIn?: boolean }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const member = signedIn ?? isSignedIn(viewer);
  const [list, setList] = useState<ProjectList | null | undefined>(undefined);
  const [mine, setMine] = useState<ForMe | null>(null);
  const [own, setOwn] = useState<MyProject[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);
  const [role, setRole] = useState('');
  const [near, setNear] = useState('');

  const load = useCallback(async (filter: { role?: string; near?: string }) => {
    const r = await api.listProjects(filter);
    setList(r.ok ? r.value : null);
  }, [api]);

  useEffect(() => {
    // A visitor gets the sign-in note and no calls (every route is for members). A member below the level gets the
    // list as a preview, and no picks: "Projects that welcome you" is asked for only when the list says they may offer.
    if (!member) return;
    let live = true;
    void api.listProjects({}).then((r) => {
      if (!live) return;
      setList(r.ok ? r.value : null);
      if (r.ok && r.value.access === 'full') void api.forMe().then((f) => { if (live) setMine(f.ok ? f.value : null); });
    });
    void api.myProjects().then((r) => { if (live && r.ok) setOwn(r.value); });
    void api.roles().then((r) => { if (live && r.ok) setRoleOptions(r.value); });
    return () => { live = false; };
  }, [api, member]);

  const canOffer = list?.access === 'full';

  if (!member) {
    return (
      <div className="flex flex-col gap-10">
        <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}><p>{t('screen.intro')}</p></PageHeader>
        <EmptyState title={t('screen.signIn')} action={<ButtonLink to="/sign-in">{t('screen.signInButton')}</ButtonLink>} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>
        <p>{t('screen.intro')}</p>
      </PageHeader>

      {mine && (
        <section aria-labelledby="cm-for-you" className="flex flex-col gap-3">
          <h2 id="cm-for-you" className="font-display text-2xl">{t('screen.forYou')}</h2>
          <p className="text-sm text-muted">{mine.usedRoles || mine.usedPlace ? t('screen.forYouIntro') : t('screen.forYouNoProfile')}</p>
          {mine.projects.length
            ? <ul className="grid gap-4 md:grid-cols-2">{mine.projects.map((p) => <ProjectCard key={p.id} project={p} canOffer api={api} />)}</ul>
            : <p className="text-sm text-muted">{t('screen.forYouEmpty')}</p>}
        </section>
      )}

      <section aria-labelledby="cm-all" className="flex flex-col gap-4">
        <h2 id="cm-all" className="font-display text-2xl">{t('screen.all')}</h2>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void load({ role, near }); }}>
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            {t('screen.filterRole')}
            <select className={`${INPUT} max-w-full`} value={role} onChange={(e) => { setRole(e.target.value); void load({ role: e.target.value, near }); }}>
              <option value="">{t('screen.anyRole')}</option>
              {roleOptions.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            {t('screen.filterPlace')}
            <input className={`${INPUT} max-w-full`} value={near} placeholder={t('screen.filterPlaceHint')} maxLength={80}
              onChange={(e) => setNear(e.target.value)} onBlur={() => void load({ role, near })} />
          </label>
        </form>
        {list === undefined && <Skeleton className="h-40" />}
        {list === null && <p role="alert">{t('screen.failed')}</p>}
        {list && !canOffer && <p className="text-sm text-muted">{t('screen.previewOnly')}</p>}
        {list && (list.projects.length
          ? <ul className="grid gap-4 md:grid-cols-2">{list.projects.map((p) => <ProjectCard key={p.id} project={p} canOffer={canOffer} api={api} />)}</ul>
          : <EmptyState title={t('screen.allEmpty')} />)}
      </section>

      <MyProjects projects={own} />
    </div>
  );
}
