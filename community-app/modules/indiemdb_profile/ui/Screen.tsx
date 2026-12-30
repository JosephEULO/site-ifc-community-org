/**
 * Settings › IndieMDb (indiemdb_profile). A member chooses to publish their credits on IndieMDb, and whether their headshots
 * and reels go with them, and sees exactly what IndieMDb would show. Nothing is published until they turn it on; turning it
 * off takes it down at once. Below their level, the page is a preview (KitScreen adds the note) and only unpublishing works.
 * Every tap target is at least 44px tall.
 */
import { useEffect, useId, useState } from 'react';
import { ButtonLink, Card, EmptyState, PageHeader, Skeleton, isSignedIn, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { profileApi, type Change, type MyChoice, type ProfileApi } from '../client/api';

const NS = moduleNamespace('indiemdb_profile');
const tap = 'min-h-11';

function Toggle({ label, help, checked, disabled, onChange }: { label: string; help?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className={`${tap} flex items-start gap-3 py-2`}>
      <input id={id} type="checkbox" className="mt-1 size-5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0"><span className="block">{label}</span>{help && <span className="block text-sm text-muted">{help}</span>}</span>
    </label>
  );
}

export default function Screen({ api = profileApi }: { api?: ProfileApi }) {
  const siteOn = isSwitchOn('app_indiemdb');
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<MyChoice | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (signedIn && siteOn) void api.mine().then(setData, () => setData(null)); }, [api, signedIn, siteOn]);

  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  // The kit gates one level deep: this page is under the connector, which is under the IndieMDb site switch.
  if (!siteOn) return <EmptyState page title={t('off.title')}>{t('off.body')}</EmptyState>;
  if (!signedIn) return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  if (data === undefined) return <>{header}<Skeleton className="h-48" /></>;
  if (data === null) return <>{header}<p role="alert">{t('screen.failed')}</p></>;

  const change = async (c: Change) => {
    setSaving(true); setFailed(false);
    const next = await api.save(c);
    if (next) setData(next); else setFailed(true);
    setSaving(false);
  };
  const canPublish = data.access === 'full';
  const { credits, headshots, reels } = data.preview;
  return (
    <>
      {header}
      <Card className="mb-6 p-4">
        <Toggle label={t('choice.publish')} help={data.published ? t('choice.publishedHelp') : t('choice.unpublishedHelp')} checked={data.published}
          disabled={saving || (!data.published && !canPublish)} onChange={(v) => change({ published: v })} />
        <Toggle label={t('choice.headshots')} checked={data.show_headshots} disabled={saving} onChange={(v) => change({ show_headshots: v })} />
        <Toggle label={t('choice.reels')} help={t('choice.reelsHelp')} checked={data.show_reels} disabled={saving} onChange={(v) => change({ show_reels: v })} />
        {!data.profile_public && <p role="note" className="mt-2 text-sm">{t('choice.profilePrivate')}</p>}
        {data.published && data.url && data.profile_public && <a className={`${tap} mt-2 inline-flex items-center underline`} href={data.url} target="_blank" rel="noreferrer">{t('choice.view')}</a>}
        {failed && <p role="alert" className="mt-2 text-sm">{t('screen.saveFailed')}</p>}
      </Card>
      <h2 className="mb-2 text-lg">{t('preview.title')}</h2>
      <p className="mb-4 text-sm text-muted">{t('preview.intro')}</p>
      {credits.length === 0 && headshots.length === 0 && reels.length === 0
        ? <EmptyState title={t('preview.emptyTitle')} action={<ButtonLink to="/settings" variant="secondary" className={tap}>{t('preview.editProfile')}</ButtonLink>}>{t('preview.emptyBody')}</EmptyState>
        : (
          <div className="grid gap-4">
            {credits.length > 0 && (
              <section aria-label={t('preview.credits')}>
                <h3 className="mb-2 font-medium">{t('preview.credits')}</h3>
                <ul className="grid gap-1">
                  {credits.map((c, i) => <li key={i} className="break-words">{c.title}{c.year ? ` (${c.year})` : ''}{c.role ? `: ${c.role}` : ''}</li>)}
                </ul>
              </section>
            )}
            {headshots.length > 0 && <p>{t('preview.headshots', { count: headshots.length })}</p>}
            {reels.length > 0 && <p>{t('preview.reels', { count: reels.length })}</p>}
          </div>
        )}
    </>
  );
}
