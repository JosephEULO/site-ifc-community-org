/**
 * Pieces 9 and 10 of the move to Cloudflare (App-Switch-Map.md): the distributor report card against a stand-in data
 * service, shaped the way supabaseReportCard.ts shaped the database's rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareReportCard';
import { setSessionToken } from '../api/cloudflareClient';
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

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const companyRow = { id: 'c1', slug: 'gravitas', name: 'Gravitas', kind: 'distributor', website: '', hidden: false, review_count: 2, avg_stars: 3.5,
  avg_transparency: 4, paid_on_time_pct: 50, would_work_again_pct: 100, my_review: true };
const reviewRow = { id: 'r1', stars: 4, transparency: 3, paid_on_time: 'yes', would_work_again: true, body: 'They paid on time and kept us posted.', year_worked: 2024,
  show_name: true, hidden: false, hidden_reason: '', created_at: 'a', updated_at: 'b', mine: false, author_id: 'p2', author_handle: 'benito', author_name: 'Ben Ito',
  author_avatar: { url: 'https://img.test/b.webp' } };

describe('the report card', () => {
  it('access from the data service, and from the app’s own switch when it can’t be reached', async () => {
    script['GET /report-card/access'] = { body: { on: true, visible: true, canReview: true, staff: false, superAdmin: false } };
    expect(await cf.reportCardAccess(me)).toEqual({ on: true, visible: true, canReview: true, staff: false, superAdmin: false });
    script['GET /report-card/access'] = { status: 500, body: { error: 'server_error' } };
    expect((await cf.reportCardAccess(me)).superAdmin).toBe(false);
  });

  it('reads the guide, companies and reviews; visitors are never asked', async () => {
    expect(await cf.getReportCardGuide(visitor)).toBeNull();
    expect(await cf.listReportCardCompanies(visitor)).toEqual([]);
    expect(await cf.listReportCardReviews(visitor, 'c1')).toEqual([]);
    expect(calls).toHaveLength(0);
    script['GET /report-card/guide'] = { body: '## Guide' };
    expect(await cf.getReportCardGuide(me)).toBe('## Guide');
    script['GET /report-card/companies'] = { body: [companyRow] };
    expect(await cf.getReportCardCompany(me, 'gravitas')).toEqual({ id: 'c1', slug: 'gravitas', name: 'Gravitas', kind: 'distributor', website: '', hidden: false,
      reviewCount: 2, avgStars: 3.5, avgTransparency: 4, paidOnTimePct: 50, wouldWorkAgainPct: 100, myReview: true });
    script['GET /report-card/companies/c1/reviews'] = { body: [reviewRow, { ...reviewRow, id: 'r2', author_id: null, author_handle: null, author_name: null, author_avatar: null }] };
    const [named, anon] = await cf.listReportCardReviews(me, 'c1');
    expect(named).toMatchObject({ id: 'r1', paidOnTime: 'yes', wouldWorkAgain: true, yearWorked: 2024, author: { id: 'p2', handle: 'benito', displayName: 'Ben Ito' } });
    expect(named!.author!.avatar.src).toBe('https://img.test/b.webp');
    expect(anon!.author).toBeNull();
  });

  it('writes, with the app’s own checks first and the data service’s words after', async () => {
    expect((await cf.addReportCardCompany(me, { name: 'G', kind: 'distributor', website: '' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST /report-card/companies'] = { body: 'c1' };
    script['GET /report-card/companies'] = { body: [companyRow] };
    expect(await cf.addReportCardCompany(me, { name: 'Gravitas', kind: 'distributor', website: '' })).toEqual({ ok: true, value: 'gravitas' });
    expect(calls[0]!.body).toEqual({ name: 'Gravitas', kind: 'distributor', website: '' });
    script['POST /report-card/reviews'] = { body: 'r1' };
    const d = { stars: 4, transparency: 3, paidOnTime: 'late' as const, wouldWorkAgain: false, body: 'Paid late but they did pay in the end.', yearWorked: null, showName: false };
    expect(await cf.saveReportCardReview(me, 'c1', d)).toEqual({ ok: true, value: 'r1' });
    expect(calls.at(-1)!.body).toEqual({ company: 'c1', stars: 4, transparency: 3, paid_on_time: 'late', would_work_again: false, body: d.body, year_worked: null, show_name: false });
    script['POST /report-card/reviews/r1/delete'] = refusal('You can only delete your own review.');
    expect(await cf.deleteReportCardReview(me, 'r1')).toEqual({ ok: false, errors: ['You can only delete your own review.'] });
    script['POST /report-card/reviews/r1/hidden'] = { body: null };
    expect(await cf.setReportCardReviewHidden(me, 'r1', true, 'Names a crew member')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ hidden: true, reason: 'Names a crew member' });
    script['POST /report-card/companies/c1'] = { body: null };
    expect(await cf.updateReportCardCompany(me, 'c1', { name: 'Gravitas', kind: 'festival', website: '', hidden: true })).toEqual({ ok: true, value: true });
    script['POST /report-card/guide'] = refusal('Only the team can edit the distribution guide.');
    expect(await cf.saveReportCardGuide(me, 'x')).toEqual({ ok: false, errors: ['Only the team can edit the distribution guide.'] });
  });
});
