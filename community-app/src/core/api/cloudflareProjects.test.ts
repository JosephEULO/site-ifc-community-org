/**
 * The project list on Cloudflare (project_details, Joey 2026-11-28): read from the data service while the switch is on;
 * the data service answers null while it is off, and the list then comes from where it always has.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareApi';
import * as mock from './mockApi';
import { setSessionToken } from './cloudflareClient';

let answer: unknown = null;
let calls: string[] = [];
beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url.replace('https://api.test', ''));
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

describe('getProjects on Cloudflare', () => {
  it('uses the data service list while it answers one, with each project’s details', async () => {
    answer = [{ id: 'f2aedee2-e113-5154-82c2-a9f68e337f5b', title: 'Eternal', kind: 'Project', stage: 'In Development', summary: 'A series.', lookingFor: [],
      still: { from: '#000', to: '#111', alt: 'Eternal' }, ownerId: 'p1', details: { image: 'p1/a.webp', banner: null, videoUrl: '', logline: 'L', synopsis: '',
        shootMonth: '', timeline: '', payType: 'paid', budgetRange: '', lookbook: null, productionCompany: '', websiteUrl: '', festivals: [] } }];
    const list = await cf.getProjects();
    expect(calls).toContain('/project-previews');
    expect(list[0]!.title).toBe('Eternal');
    expect(list[0]!.details?.payType).toBe('paid');
  });

  it('keeps the old list while the switch is off (the data service says null)', async () => {
    answer = null;
    expect(await cf.getProjects()).toEqual(await mock.getProjects());
  });
});
