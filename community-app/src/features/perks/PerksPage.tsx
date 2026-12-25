import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  deletePerk, emptyPerk, isExpired, listPerks, PERK_KINDS, perkKindLabel, PERKS_ARE_DEMO, perksAccess, savePerk,
  type Perk, type PerkDraft, type PerkKind, type PerksAccess,
} from '@/core/perks';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, Icon, inputClass, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { fmtDate, useT } from '@/core/i18n';

/** A perk's kind in the language on screen ("Local business"), or its plural for the filter ("Local businesses"). */
function usePerkKinds() {
  const { t } = useT('perks');
  return {
    label: (k: PerkKind) => t(`Kinds.${k}.label`, { defaultValue: perkKindLabel(k) }),
    plural: (k: PerkKind) => t(`Kinds.${k}.plural`, { defaultValue: PERK_KINDS.find((x) => x.id === k)?.plural ?? perkKindLabel(k) }),
  };
}

function usePerks() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const access = useQuery({ queryKey: ['perks', 'access', account.id, version], queryFn: () => perksAccess(viewer) });
  return { viewer, key: [account.id, version] as const, access: access.data, loading: access.isLoading, refresh: () => qc.invalidateQueries({ queryKey: ['perks'] }) };
}

function PerksGate({ access, children }: { access: PerksAccess | undefined; children: React.ReactNode }) {
  const { t } = useT('perks');
  if (!access) return null;
  if (!access.visible) {
    return access.on
      ? <EmptyState page title={t('PerksGate.signIn')} action={<ButtonLink to="/sign-in" variant="secondary">{t('PerksGate.signInButton')}</ButtonLink>}>{t('PerksGate.signInBody')}</EmptyState>
      : <EmptyState page title={t('PerksGate.unavailable')} action={<ButtonLink to="/" variant="secondary">{t('PerksGate.home')}</ButtonLink>}>{t('PerksGate.unavailableBody')}</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="min-w-0 flex-1">{t('PerksGate.off')}</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">{t('PerksGate.adminModules')}</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

/** Member perks (Joey's build queue, 2026-11-16): discounts and members-only screenings, listed by the team. */
export function PerksPage() {
  const { viewer, key, access, loading } = usePerks();
  const perks = useQuery({ queryKey: ['perks', 'list', ...key], queryFn: () => listPerks(viewer), enabled: Boolean(access?.visible) });
  const [kind, setKind] = useState<PerkKind | ''>('');
  const [editing, setEditing] = useState<null | { perk?: Perk }>(null);
  const { t } = useT('perks');
  const kinds = usePerkKinds();
  if (loading) return <Skeleton className="h-96" />;
  const shown = (perks.data ?? []).filter((p) => !kind || p.kind === kind);
  const kindsInUse = PERK_KINDS.filter((k) => (perks.data ?? []).some((p) => p.kind === k.id));
  return (
    <PerksGate access={access}>
      <PageHeader eyebrow={t('PerksPage.eyebrow')} title={t('PerksPage.title')} actions={<div className="flex flex-wrap items-center gap-3">{PERKS_ARE_DEMO && <MockBadge>{t('PerksPage.sample')}</MockBadge>}{access?.staff && <Button type="button" onClick={() => setEditing({})}>{t('PerksPage.add')}</Button>}</div>}>
        {t('PerksPage.intro')}
      </PageHeader>
      {kindsInUse.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label={t('PerksPage.kindFilter')}>
          {[{ id: '' as const }, ...kindsInUse].map((k) => (
            <button key={k.id || 'all'} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
              className={`rounded-full border px-3 py-1 text-sm ${kind === k.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-tungsten'}`}>{k.id ? kinds.plural(k.id) : t('common:all')}</button>
          ))}
        </div>
      )}
      {perks.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
        <EmptyState level="h2" title={t('PerksPage.empty')}>{access?.staff ? t('PerksPage.emptyStaff') : t('PerksPage.emptyMember')}</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => <li key={p.id}><PerkCard perk={p} staff={Boolean(access?.staff)} onEdit={() => setEditing({ perk: p })} /></li>)}
        </ul>
      )}
      {editing && <PerkDialog perk={editing.perk} onClose={() => setEditing(null)} />}
    </PerksGate>
  );
}

function PerkCard({ perk: p, staff, onEdit }: { perk: Perk; staff: boolean; onEdit: () => void }) {
  const { viewer, refresh } = usePerks();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useT('perks');
  const kinds = usePerkKinds();
  const expired = isExpired(p);
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.code); setCopied(true); } catch { setError(t('PerkCard.copyFailed')); }
  };
  return (
    <Card as="article" className="flex h-full flex-col gap-2 p-5">
      <p className="label-caps text-muted">{kinds.label(p.kind)}{p.location ? ` · ${p.location}` : ''}</p>
      <h2 className="font-display text-xl">{p.title}</h2>
      <p className="text-sm font-medium text-tungsten">{p.partner}</p>
      {p.description && <p className="text-sm text-text/85">{p.description}</p>}
      {p.expiresOn && <p className="text-xs text-muted">{t(expired ? 'PerkCard.expired' : 'PerkCard.until', { date: fmtDate(`${p.expiresOn}T12:00:00`, { month: 'short', day: 'numeric', year: 'numeric' }) })}</p>}
      {staff && (!p.published || expired) && <p className="text-xs text-muted">{!p.published ? t('PerkCard.hidden') : t('PerkCard.noLongerSeen')}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        {p.code && (
          <>
            <code dir="ltr" className="rounded-md border border-dashed border-tungsten/60 px-3 py-1.5 font-mono text-sm tracking-wider text-tungsten" aria-label={t('PerkCard.code', { code: p.code })}>{p.code}</code>
            <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => void copy()}>{copied ? t('common:copied') : t('PerkCard.copy')}{" "}<span className="sr-only">{t('PerkCard.for', { title: p.title })}</span></Button>
          </>
        )}
        {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-sm text-tungsten hover:underline">{t('PerkCard.get')}<span className="sr-only">: {p.title}</span><Icon name="arrow" className="size-3.5" /></a>}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {staff && (
        <div className="flex gap-2 border-t border-line pt-2">
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onEdit}>{t('common:edit')}{" "}<span className="sr-only">{p.title}</span></Button>
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={async () => {
            if (!window.confirm(t('PerkCard.confirmRemove', { title: p.title }))) return;
            const r = await deletePerk(viewer, p.id); setError(r.ok ? null : r.errors[0] ?? null); void refresh();
          }}>{t('common:remove')}{" "}<span className="sr-only">{p.title}</span></Button>
        </div>
      )}
    </Card>
  );
}

function PerkDialog({ perk, onClose }: { perk?: Perk; onClose: () => void }) {
  const { viewer, refresh } = usePerks();
  const [d, setD] = useState<PerkDraft>(() => (perk ? { ...perk } : emptyPerk()));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { t } = useT('perks');
  const kinds = usePerkKinds();
  const field = <K extends keyof PerkDraft>(k: K) => (v: PerkDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const text = (k: 'title' | 'partner' | 'code' | 'link' | 'location') => (e: React.ChangeEvent<HTMLInputElement>) => field(k)(e.target.value);
  return (
    <AdminDialog title={perk ? t('PerkDialog.editTitle', { title: perk.title }) : t('PerksPage.add')} description={t('PerkDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await savePerk(viewer, perk?.id ?? null, d);
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        void refresh(); onClose();
      }}>
        <ErrorList errors={errors} />
        <label className={fieldLabelClass}>{t('PerkDialog.title')}<input value={d.title} maxLength={120} onChange={text('title')} placeholder={t('PerkDialog.titlePlaceholder')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('PerkDialog.partner')}<input value={d.partner} maxLength={120} onChange={text('partner')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>{t('PerkDialog.kind')}
            <select value={d.kind} onChange={(e) => field('kind')(e.target.value as PerkKind)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{PERK_KINDS.map((k) => <option key={k.id} value={k.id}>{kinds.label(k.id)}</option>)}</select>
          </label>
        </div>
        <label className={fieldLabelClass}>{t('PerkDialog.how')}<textarea value={d.description} rows={3} maxLength={2000} onChange={(e) => field('description')(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('PerkDialog.code')}<input value={d.code} maxLength={60} onChange={text('code')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>{t('PerkDialog.link')}<input type="url" value={d.link} onChange={text('link')} placeholder="https://" /* i18n-ignore: a web address */ className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('PerkDialog.where')}<input value={d.location} maxLength={120} onChange={text('location')} placeholder={t('PerkDialog.wherePlaceholder')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>{t('PerkDialog.lastDay')}<input type="date" value={d.expiresOn ?? ''} onChange={(e) => field('expiresOn')(e.target.value || null)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={d.published} onChange={(e) => field('published')(e.target.checked)} className="mt-1" /><span>{t('PerkDialog.show')}</span></label>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={busy}>{perk ? t('PerkDialog.save') : t('PerkDialog.addPerk')}</Button></div>
      </form>
    </AdminDialog>
  );
}
