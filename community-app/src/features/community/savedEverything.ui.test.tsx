/** Joey, Nov 28: "Any object that can be saved should appear in the Saved Section in the Menu" (switch saved_everything). */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { buildViewer, getProjects } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { listCastingCalls, listJobs, saveCastingCall, saveJob, toggleSavedListing } from '@/core/collab';
import { getProjectDirectory, toggleProjectBookmark } from '@/core/projectsDir';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

async function saveOneOfEach() {
  const me = buildViewer('m-maya');
  const [call] = await listCastingCalls(me);
  const [job] = await listJobs(me);
  const dir = await getProjectDirectory(me);
  const project = (await getProjects()).find((p) => dir.some((d) => d.id === p.id && !d.saved))!;
  await toggleSavedListing(me, { castingCallId: call!.id });
  await toggleSavedListing(me, { jobId: job!.id });
  await toggleProjectBookmark(me, project.id);
  return { call: call!, job: job!, project };
}

describe('Saved shows everything saved, grouped by kind', () => {
  afterEach(() => adminStore.setModule('saved_everything', false));

  it('switch on: saved projects, casting calls and jobs each get their group, linking to the item', async () => {
    useSession.setState({ accountId: 'member' });
    adminStore.setModule('saved_everything', true);
    const { call, job, project } = await saveOneOfEach();
    renderAt('/saved');
    const projects = await screen.findByRole('region', { name: /Saved projects/ }, { timeout: 5000 });
    expect(projects.querySelector(`a[href="/projects/${project.id}"]`)).not.toBeNull();
    const casting = await screen.findByRole('region', { name: /Saved casting calls/ });
    expect(casting.querySelector(`a[href="/casting/${call.id}"]`)).not.toBeNull();
    const jobs = await screen.findByRole('region', { name: /Saved jobs/ });
    expect(jobs.querySelector(`a[href="/jobs/${job.id}"]`)).not.toBeNull();
    // Undo, so the saves don't carry into other tests.
    const me = buildViewer('m-maya');
    await toggleSavedListing(me, { castingCallId: call.id });
    await toggleSavedListing(me, { jobId: job.id });
    await toggleProjectBookmark(me, project.id);
  });

  it('a saved job that has been filled stays on Saved, marked Closed (Joey: "Keep it, mark Closed")', async () => {
    useSession.setState({ accountId: 'member' });
    adminStore.setModule('saved_everything', true);
    const me = buildViewer('m-maya');
    const job = (await listJobs(me)).find((j) => j.postedBy && j.postedBy.id !== 'm-maya')!;
    const poster = buildViewer(job.postedBy!.id);
    const input = { title: job.title, kind: job.kind, department: job.department, rate: job.rate, dates: job.dates, location: job.location, remote: job.remote, description: job.description, applyBy: job.applyBy };
    await toggleSavedListing(me, { jobId: job.id });
    expect((await saveJob(poster, job.id, { ...input, status: 'filled' })).ok).toBe(true);
    renderAt('/saved');
    const jobs = await screen.findByRole('region', { name: /Saved jobs/ }, { timeout: 5000 });
    expect(jobs.querySelector(`a[href="/jobs/${job.id}"]`)?.textContent).toMatch(/Closed/);
    await saveJob(poster, job.id, { ...input, status: 'open' });
    await toggleSavedListing(me, { jobId: job.id });
  });

  it('a saved casting call whose apply-by date has passed is marked Closed too', async () => {
    useSession.setState({ accountId: 'member' });
    adminStore.setModule('saved_everything', true);
    const me = buildViewer('m-maya');
    const call = (await listCastingCalls(me)).find((c) => c.postedBy && c.postedBy.id !== 'm-maya' && c.status === 'open')!;
    const poster = buildViewer(call.postedBy!.id);
    const input = { title: call.title, roleName: call.roleName, description: call.description, paid: call.paid, pay: call.pay, shootDates: call.shootDates, location: call.location, remote: call.remote };
    await toggleSavedListing(me, { castingCallId: call.id });
    const saved = await saveCastingCall(poster, call.id, { ...input, applyBy: '2020-01-31' });
    expect(saved.ok).toBe(true);
    renderAt('/saved');
    const casting = await screen.findByRole('region', { name: /Saved casting calls/ }, { timeout: 5000 });
    expect(casting.querySelector(`a[href="/casting/${call.id}"]`)?.textContent).toMatch(/Closed/);
    await saveCastingCall(poster, call.id, { ...input, applyBy: call.applyBy });
    await toggleSavedListing(me, { castingCallId: call.id });
  });

  it('switch off (the default): Saved shows members and posts only', async () => {
    useSession.setState({ accountId: 'member' });
    const { call, job, project } = await saveOneOfEach();
    renderAt('/saved');
    await screen.findByRole('heading', { name: /Saved posts/ }, { timeout: 5000 });
    expect(screen.queryByRole('region', { name: /Saved projects|Saved casting calls|Saved jobs/ })).toBeNull();
    const me = buildViewer('m-maya');
    await toggleSavedListing(me, { castingCallId: call.id });
    await toggleSavedListing(me, { jobId: job.id });
    await toggleProjectBookmark(me, project.id);
  });
});
