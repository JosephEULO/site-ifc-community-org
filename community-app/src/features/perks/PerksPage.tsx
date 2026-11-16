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

function usePerks() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const access = useQuery({ queryKey: ['perks', 'access', account.id, version], queryFn: () => perksAccess(viewer) });
  return { viewer, key: [account.id, version] as const, access: access.data, loading: access.isLoading, refresh: () => qc.invalidateQueries({ queryKey: ['perks'] }) };
}

function PerksGate({ access, children }: { access: PerksAccess | undefined; children: React.ReactNode }) {
  if (!access) return null;
  if (!access.visible) {
    return access.on
      ? <EmptyState page title="Sign in to see member perks" action={<ButtonLink to="/sign-in" variant="secondary">Sign in</ButtonLink>}>Members get discounts from local businesses and gear houses, and seats at members-only screenings.</EmptyState>
      : <EmptyState page title="This page isn’t available" action={<ButtonLink to="/" variant="secondary">Back to Home</ButtonLink>}>It may have moved, or it isn’t open right now.</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="flex-1">Member perks are switched off. Only you can see them while you set them up; members see nothing until you switch the module on.</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">Admin, Modules</ButtonLink>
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
  if (loading) return <Skeleton className="h-96" />;
  const shown = (perks.data ?? []).filter((p) => !kind || p.kind === kind);
  const kindsInUse = PERK_KINDS.filter((k) => (perks.data ?? []).some((p) => p.kind === k.id));
  return (
    <PerksGate access={access}>
      <PageHeader eyebrow="For members" title="Member perks" actions={<div className="flex flex-wrap items-center gap-3">{PERKS_ARE_DEMO && <MockBadge>Sample perks</MockBadge>}{access?.staff && <Button type="button" onClick={() => setEditing({})}>Add a perk</Button>}</div>}>
        Discounts from local businesses and gear houses, and seats at members-only screenings. Codes are for members only, so please don’t share them outside the Collective.
      </PageHeader>
      {kindsInUse.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Kind of perk">
          {[{ id: '' as const, plural: 'All' }, ...kindsInUse].map((k) => (
            <button key={k.id || 'all'} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
              className={`rounded-full border px-3 py-1 text-sm ${kind === k.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-tungsten'}`}>{k.plural}</button>
          ))}
        </div>
      )}
      {perks.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
        <EmptyState level="h2" title="No perks yet">{access?.staff ? 'Add the first perk for members.' : 'The team adds perks here. Check back soon.'}</EmptyState>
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
  const expired = isExpired(p);
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.code); setCopied(true); } catch { setError('Couldn’t copy. Select the code and copy it yourself.'); }
  };
  return (
    <Card as="article" className="flex h-full flex-col gap-2 p-5">
      <p className="label-caps text-muted">{perkKindLabel(p.kind)}{p.location ? ` · ${p.location}` : ''}</p>
      <h2 className="font-display text-xl">{p.title}</h2>
      <p className="text-sm font-medium text-tungsten">{p.partner}</p>
      {p.description && <p className="text-sm text-text/85">{p.description}</p>}
      {p.expiresOn && <p className="text-xs text-muted">{expired ? 'Expired' : 'Until'} {new Date(`${p.expiresOn}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>}
      {staff && (!p.published || expired) && <p className="text-xs text-muted">{!p.published ? 'Hidden from members' : 'Members no longer see it'}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        {p.code && (
          <>
            <code className="rounded-md border border-dashed border-tungsten/60 px-3 py-1.5 font-mono text-sm tracking-wider text-tungsten" aria-label={`Code ${p.code}`}>{p.code}</code>
            <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy code'}{" "}<span className="sr-only">for {p.title}</span></Button>
          </>
        )}
        {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-sm text-tungsten hover:underline">Get the perk<span className="sr-only">: {p.title}</span><Icon name="arrow" className="size-3.5" /></a>}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {staff && (
        <div className="flex gap-2 border-t border-line pt-2">
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onEdit}>Edit{" "}<span className="sr-only">{p.title}</span></Button>
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={async () => {
            if (!window.confirm(`Remove “${p.title}”?`)) return;
            const r = await deletePerk(viewer, p.id); setError(r.ok ? null : r.errors[0] ?? null); void refresh();
          }}>Remove{" "}<span className="sr-only">{p.title}</span></Button>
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
  const field = <K extends keyof PerkDraft>(k: K) => (v: PerkDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const text = (k: 'title' | 'partner' | 'code' | 'link' | 'location') => (e: React.ChangeEvent<HTMLInputElement>) => field(k)(e.target.value);
  return (
    <AdminDialog title={perk ? `Edit ${perk.title}` : 'Add a perk'} description="Members see it on Member perks. Give a code, a link, or both." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await savePerk(viewer, perk?.id ?? null, d);
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        void refresh(); onClose();
      }}>
        <ErrorList errors={errors} />
        <label className={fieldLabelClass}>Title<input value={d.title} maxLength={120} onChange={text('title')} placeholder="15% off weekend rentals" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>Business or partner<input value={d.partner} maxLength={120} onChange={text('partner')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>Kind
            <select value={d.kind} onChange={(e) => field('kind')(e.target.value as PerkKind)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{PERK_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
          </label>
        </div>
        <label className={fieldLabelClass}>How it works<textarea value={d.description} rows={3} maxLength={2000} onChange={(e) => field('description')(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>Code<input value={d.code} maxLength={60} onChange={text('code')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>Link<input type="url" value={d.link} onChange={text('link')} placeholder="https://" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>Where (optional)<input value={d.location} maxLength={120} onChange={text('location')} placeholder="Brooklyn, NY" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>Last day (optional)<input type="date" value={d.expiresOn ?? ''} onChange={(e) => field('expiresOn')(e.target.value || null)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={d.published} onChange={(e) => field('published')(e.target.checked)} className="mt-1" /><span>Show it to members</span></label>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{perk ? 'Save perk' : 'Add perk'}</Button></div>
      </form>
    </AdminDialog>
  );
}
