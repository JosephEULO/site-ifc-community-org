import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { getProjects } from '@/core/api';
import { COLLAB_IS_DEMO, getCastingCall, listCastingCalls, postingAccess, saveCastingCall, type CastingCall, type NewCastingCall } from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import type { MockStill } from '@/core/types';
import { Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Pill, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { ApplicationsPanel, ApplyDialog } from './Applications';
import { listingStill, MemberChip, Poster, shortDate } from './shared';

const blank: NewCastingCall = { title: '', roleName: '', description: '', paid: false, pay: '', shootDates: '', location: '', remote: false, applyBy: null };

export function CastingCallDialog({ call, projectId, onClose }: { call?: CastingCall; projectId?: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const [input, setInput] = useState<NewCastingCall>(call ? { ...call } : { ...blank, projectId: projectId ?? null });
  const set = <K extends keyof NewCastingCall>(k: K, v: NewCastingCall[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => saveCastingCall(viewer, call?.id ?? null, input), onClose);
  return (
    <AdminDialog title={call ? 'Edit casting call' : 'Post a casting call'} description="Members from the Talent tier up can apply. Their applications come to you only." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} placeholder="Lead for a short drama" /></label>
        <label className={labelClass}>The role<input value={input.roleName} maxLength={80} onChange={(e) => set('roleName', e.target.value)} className={inputClass} placeholder="Marisol, 30s" /></label>
        <label className={labelClass}>About the role and the shoot<textarea value={input.description} rows={4} maxLength={3000} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.paid} onChange={(e) => set('paid', e.target.checked)} />This role is paid</label>
        {input.paid && <label className={labelClass}>What it pays<input value={input.pay} maxLength={120} onChange={(e) => set('pay', e.target.value)} className={inputClass} placeholder="$200 a day" /></label>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Shoot dates<input value={input.shootDates} maxLength={120} onChange={(e) => set('shootDates', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Apply by<input type="date" value={input.applyBy ?? ''} onChange={(e) => set('applyBy', e.target.value || null)} className={inputClass} /></label>
          <label className={labelClass}>Location<input value={input.location} maxLength={100} onChange={(e) => set('location', e.target.value)} className={inputClass} /></label>
          <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={input.remote} onChange={(e) => set('remote', e.target.checked)} />Can be done remotely</label>
        </div>
        {call && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={(input.status ?? call.status) === 'closed'} onChange={(e) => set('status', e.target.checked ? 'closed' : 'open')} />Closed to new applications</label>}
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.pending}>{call ? 'Save' : 'Post casting call'}</Button></div>
      </form>
    </AdminDialog>
  );
}

const pay = (c: CastingCall) => (c.paid ? c.pay : 'Unpaid');

export function CastingCallCard({ call: c, still }: { call: CastingCall; still?: MockStill }) {
  return (
    <Link to={`/casting/${c.id}`} className="block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
      <Poster still={listingStill(c.id, `Casting call: ${c.roleName}`, still)} icon="casting" className="h-28" />
      <div className="p-4">
        <p className="label-caps text-tungsten">{c.roleName}</p>
        <p className="mt-1 font-medium">{c.title}</p>
        <p className="mt-1 text-sm text-muted">{[pay(c), c.remote ? 'Remote' : c.location].filter(Boolean).join(' · ')}</p>
        {c.applyBy && <p className="mt-1 text-xs text-muted">Apply by {shortDate(c.applyBy)}</p>}
      </div>
    </Link>
  );
}

/** Casting calls (milestone 9): Filmmaker tier and up post them; Talent tier and up apply through the site. */
export function CastingPage() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['casting', viewer.member?.id, version], queryFn: () => listCastingCalls(viewer) });
  const { data: projects } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const [posting, setPosting] = useState(false);
  const access = postingAccess(viewer);
  const stillFor = (c: CastingCall) => projects?.find((p) => p.id === c.projectId)?.still;
  return (
    <div>
      <PageHeader eyebrow="Make" title="Casting calls" actions={<div className="flex items-center gap-3">{COLLAB_IS_DEMO && <MockBadge>Sample calls</MockBadge>}{access.canPostCasting && <Button type="button" onClick={() => setPosting(true)}>Post a casting call</Button>}</div>}>
        Roles open across the community. {access.canApplyCasting ? 'Apply through the site; your application goes to the poster only.' : 'Applying starts at the Talent tier.'}
      </PageHeader>
      {isLoading ? <Skeleton className="h-40" /> : !data?.length ? <EmptyState level="h2" title="No open casting calls">Check back soon, or browse Actors & Crew.</EmptyState> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.map((c) => <li key={c.id}><CastingCallCard call={c} still={stillFor(c)} /></li>)}</ul>
      )}
      {posting && <CastingCallDialog onClose={() => setPosting(false)} />}
    </div>
  );
}

export function CastingCallPage() {
  const { id = '' } = useParams();
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: call, isLoading } = useQuery({ queryKey: ['casting-call', id, viewer.member?.id, version], queryFn: () => getCastingCall(viewer, id) });
  const { data: projects } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const [applying, setApplying] = useState(false);
  const [editing, setEditing] = useState(false);
  if (isLoading) return <Skeleton className="h-60" />;
  if (!call) return <EmptyState page title="This casting call isn’t here" action={<ButtonLink to="/casting" variant="secondary">All casting calls</ButtonLink>} />;
  const project = projects?.find((p) => p.id === call.projectId);
  const isPoster = call.postedBy?.id === viewer.member?.id || isSuperAdmin(viewer);
  // Moderators and the Super Admin can edit anyone's post (Joey, 2026-11-14); applications stay with the poster.
  const canEdit = isPoster || canModerate(viewer);
  const access = postingAccess(viewer);
  const closed = call.status === 'closed' || Boolean(call.applyBy && call.applyBy < new Date().toISOString().slice(0, 10));
  return (
    <div>
      <Link to="/casting" className="text-sm text-muted hover:text-tungsten">← All casting calls</Link>
      <Card className="mt-3 overflow-hidden">
        <Poster still={listingStill(call.id, `Casting call: ${call.roleName}`, project?.still)} icon="casting" className="h-48" />
        <div className="p-6">
          <div className="flex flex-wrap gap-2"><Pill tone="tungsten">{call.paid ? call.pay : 'Unpaid'}</Pill>{call.remote && <Pill>Remote</Pill>}{closed && <Pill>Closed</Pill>}</div>
          <p className="mt-3 label-caps text-tungsten">{call.roleName}</p>
          <h1 className="mt-1 font-display text-4xl">{call.title}</h1>
          {project && <p className="mt-1 text-sm text-muted">For <Link to={`/projects/${project.id}`} className="text-text hover:underline">{project.title}</Link></p>}
          <p className="mt-4 whitespace-pre-line">{call.description}</p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            {call.shootDates && <div><dt className="text-muted">Shoot dates</dt><dd>{call.shootDates}</dd></div>}
            {(call.location || call.remote) && <div><dt className="text-muted">Where</dt><dd>{call.remote ? 'Remote' : call.location}</dd></div>}
            {call.applyBy && <div><dt className="text-muted">Apply by</dt><dd>{shortDate(call.applyBy)}</dd></div>}
          </dl>
          {call.postedBy && <div className="mt-4 text-sm"><MemberChip member={call.postedBy} note={`Posted ${shortDate(call.createdAt)}`} /></div>}
          <div className="mt-5 flex flex-wrap gap-3">
            {!isPoster && !closed && (access.canApplyCasting ? <Button type="button" onClick={() => setApplying(true)}>Apply</Button> : <p className="text-sm text-muted">Applying to casting calls starts at the Talent tier. <Link to="/settings#membership" className="text-tungsten hover:underline">See tiers</Link></p>)}
            {canEdit && <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Edit or close</Button>}
          </div>
          <ApplicationsPanel target={{ castingCallId: call.id }} isPoster={isPoster} />
        </div>
      </Card>
      {applying && <ApplyDialog target={{ castingCallId: call.id }} title={call.roleName} onClose={() => setApplying(false)} />}
      {editing && <CastingCallDialog call={call} onClose={() => setEditing(false)} />}
    </div>
  );
}
