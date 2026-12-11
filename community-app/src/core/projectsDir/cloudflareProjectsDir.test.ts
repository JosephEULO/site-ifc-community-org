/**
 * Piece 6 of the move to Cloudflare (App-Switch-Map.md): the Projects page extras against a stand-in data service. They
 * send what the data service needs and shape its answers the same way supabaseProjectsDir.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareProjectsDir';
import { setSessionToken } from '../api/cloudflareClient';
import { projectErrorText, type ProjectFormInput } from './types';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (...words: string[]): Answer => ({ status: 400, body: { error: 'refused', errors: words } });
const form: ProjectFormInput = { title: ' Night Swim ', summary: ' A lifeguard looks for something lost. ', stageKey: 'production', genre: 'Drama', format: 'Short', location: 'Brooklyn',
  lookingFor: [' Gaffer ', ' '], needs: ['crew'] };

describe('the directory and who may create', () => {
  it('reads the directory with its faces, and throws when the data service refuses', async () => {
    script['GET /project-directory'] = { body: [{ id: 'pr1', stageKey: 'production', genre: 'Drama', format: 'Short', location: '', needs: ['crew'], featuredRank: 1, interested: 2,
      iAmInterested: true, saved: false, teamSize: 1, createdAt: '2026-11-20T10:00:00.000Z', faces: [{ id: 'p2', handle: 'benito', display_name: 'Ben Ito', avatar: null }] }] };
    const dir = await cf.getProjectDirectory(visitor);
    expect(dir[0]).toMatchObject({ id: 'pr1', featuredRank: 1, interested: 2, iAmInterested: true });
    expect(dir[0]!.faces).toEqual([{ id: 'p2', handle: 'benito', displayName: 'Ben Ito', avatar: { from: '#2a2118', to: '#0b0b0d', alt: 'Ben Ito' } }]);
    script['GET /project-directory'] = { status: 500, body: { error: 'server_error' } };
    await expect(cf.getProjectDirectory(visitor)).rejects.toThrow();
  });

  it('asks whether you may create and how many are left', async () => {
    expect(await cf.canCreateProjects(visitor)).toBe(false);
    expect(await cf.getProjectAllowance(visitor)).toEqual({ canCreate: false, limit: null, left: 0, nextAt: null });
    expect(calls).toHaveLength(0);
    script['GET /project-can-create'] = { body: true };
    expect(await cf.canCreateProjects(me)).toBe(true);
    script['GET /project-allowance'] = { body: { canCreate: true, limit: 3, left: 2, nextAt: null } };
    expect(await cf.getProjectAllowance(me)).toEqual({ canCreate: true, limit: 3, left: 2, nextAt: null });
    script['GET /project-allowance'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.getProjectAllowance(me)).toEqual({ canCreate: false, limit: null, left: 0, nextAt: null });
  });
});

describe('creating, editing, following and featuring', () => {
  it('sends the cleaned form and shows refusals in the viewer’s language', async () => {
    script['POST /project-create'] = { body: 'pr9' };
    expect(await cf.createProjectFull(me, form)).toEqual({ ok: true, value: 'pr9' });
    expect(calls.at(-1)!.body).toEqual({ d: { ...form, title: 'Night Swim', summary: 'A lifeguard looks for something lost.', lookingFor: ['Gaffer'] } });
    script['POST /project-create'] = refusal('Creating projects comes with the Filmmaker membership and up.');
    expect(await cf.createProjectFull(me, form)).toEqual({ ok: false, errors: [projectErrorText('Creating projects comes with the Filmmaker membership and up.')] });
    script['POST /projects/pr1/details'] = refusal("Only the project's owner or the team can edit it.");
    expect(await cf.saveProjectDetails(me, 'pr1', form)).toEqual({ ok: false, errors: [projectErrorText("Only the project's owner or the team can edit it.")] });
    script['POST /projects/pr1/details'] = { body: true };
    expect(await cf.saveProjectDetails(me, 'pr1', form)).toEqual({ ok: true, value: undefined });
  });

  it('toggles follows and saves, and saves the featured picks', async () => {
    script['POST /projects/pr1/interest'] = { body: true };
    expect(await cf.toggleProjectInterest(me, 'pr1')).toEqual({ ok: true, value: true });
    script['POST /projects/pr1/bookmark'] = { body: false };
    expect(await cf.toggleProjectBookmark(me, 'pr1')).toEqual({ ok: true, value: false });
    script['POST /project-featured'] = { body: true };
    expect(await cf.saveFeaturedProjects(me, ['pr1', 'pr2'])).toEqual({ ok: true, value: undefined });
    expect(calls.at(-1)!.body).toEqual({ projects: ['pr1', 'pr2'] });
  });
});

describe('reports and moderation', () => {
  it('reports a project after the app’s own checks', async () => {
    const bad = await cf.reportProject(me, 'pr1', 'nope');
    expect(bad.ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /projects/pr1/report'] = { body: 'r1' };
    expect(await cf.reportProject(me, 'pr1', 'spam', '  ad  ')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ reason: 'spam', note: 'ad' });
  });

  it('reads the queue (null for members), resolves, hides and reads the review state', async () => {
    script['GET /project-reports'] = { body: null };
    expect(await cf.getProjectReportQueue(me)).toBeNull();
    script['GET /project-reports'] = { body: [{ projectId: 'pr1', title: 'Harbor', summary: 's', owner: { id: 'p2', handle: 'olaowner', display_name: 'Ola Owner', avatar: null },
      hidden: false, createdAt: 'x', firstReportedAt: 'y', reports: [{ id: 'r1', reason: 'spam', note: '', createdAt: 'y' }] }] };
    expect((await cf.getProjectReportQueue(me))![0]!.owner).toEqual({ id: 'p2', handle: 'olaowner', displayName: 'Ola Owner', avatar: { from: '#2a2118', to: '#0b0b0d', alt: 'Ola Owner' } });
    script['POST /projects/pr1/resolve-report'] = { body: 2 };
    expect(await cf.resolveProjectReport(me, 'pr1', 'hide', 'Ad')).toEqual({ ok: true, value: 2 });
    expect(calls.at(-1)!.body).toEqual({ action: 'hide', note: 'Ad' });
    script['POST /projects/pr1/hidden'] = refusal('Only moderators can hide or show a project.');
    expect(await cf.setProjectHidden(me, 'pr1', true)).toEqual({ ok: false, errors: [projectErrorText('Only moderators can hide or show a project.')] });
    expect(await cf.getProjectReviewState(visitor, 'pr1')).toBeNull();
    script['GET /projects/pr1/review-state'] = { body: 'in_review' };
    expect(await cf.getProjectReviewState(me, 'pr1')).toBe('in_review');
    script['GET /projects/pr1/review-state'] = { body: 'odd' };
    expect(await cf.getProjectReviewState(me, 'pr1')).toBeNull();
  });
});
