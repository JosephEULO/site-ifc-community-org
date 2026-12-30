/**
 * Staff edits, profile links and credit import (Joey, 2026-11-14), in the preview's data layer. The database
 * (supabase/tests/staffEdits.test.ts) enforces the same rules.
 */
import { describe, expect, it } from 'vitest';
import { buildViewer, changeMemberSignIn, findCredits, getAuditLog, updateProfile } from './mockApi';
import { store } from './store';
import { canEditMemberImages, canEditMemberProfile, canManageSignIn } from '../permissions';
import { imdbNameId, linkProblems } from '../profile/links';
import type { ProfileWrite } from '../profile/schema';

function writeFor(memberId: string, patch: Partial<ProfileWrite> = {}): ProfileWrite {
  const m = store.byId(memberId)!;
  return { displayName: m.displayName, handle: m.handle, pronouns: m.pronouns ?? '', location: m.location, bio: m.bio, openToCollaborate: m.openToCollaborate, roles: m.roles, portfolio: m.portfolio, links: m.links, ...patch };
}

describe('staff edits', () => {
  const joey = () => buildViewer('m-joseph');
  const sam = () => buildViewer('m-sam');
  const maya = () => buildViewer('m-maya');

  it('moderators and the Super Admin edit members’ profiles; moderators never the Super Admin’s; staff edits are logged', async () => {
    expect(canEditMemberProfile(sam(), store.byId('m-maya')!)).toBe(true);
    expect(canEditMemberProfile(sam(), store.byId('m-joseph')!)).toBe(false);
    expect(canEditMemberProfile(maya(), store.byId('m-theo')!)).toBe(false);
    const r = await updateProfile(sam(), 'm-maya', writeFor('m-maya', { bio: 'Cinematographer and colourist.' }));
    expect(r.ok).toBe(true);
    expect((await updateProfile(sam(), 'm-joseph', writeFor('m-joseph', { bio: 'x' }))).ok).toBe(false);
    const log = await getAuditLog(joey());
    expect(log?.[0]).toMatchObject({ summary: "Edited Maya Okafor's profile", detail: 'Changed the bio' });
  });

  it('SA-001: the Super Admin edits everyone’s profile and pictures, staff included, logged; members and Moderators keep their limits', async () => {
    const samRow = store.byId('m-sam')!; // a Moderator
    expect(canEditMemberProfile(joey(), samRow)).toBe(true);
    expect(canEditMemberImages(joey(), samRow)).toBe(true);
    expect(canEditMemberProfile(joey(), { ...samRow, moderatesRoom: true })).toBe(true);
    expect(canEditMemberProfile(maya(), samRow)).toBe(false);
    expect(canEditMemberImages(maya(), samRow)).toBe(false);
    expect(canEditMemberProfile(sam(), { ...store.byId('m-maya')!, moderatesRoom: true })).toBe(false);
    expect(canEditMemberProfile(joey(), { ...samRow, isAi: true })).toBe(false);
    const r = await updateProfile(joey(), 'm-sam', writeFor('m-sam', { bio: 'Moderator and editor.' }));
    expect(r.ok).toBe(true);
    expect((await getAuditLog(joey()))?.[0]).toMatchObject({ summary: "Edited Sam Whitlock's profile", detail: 'Changed the bio' });
  });

  it('only the Super Admin changes a member’s sign-in, never their own', async () => {
    expect(canManageSignIn(joey(), store.byId('m-maya')!)).toBe(true);
    expect(canManageSignIn(sam(), store.byId('m-maya')!)).toBe(false);
    expect((await changeMemberSignIn(sam(), 'm-maya', { kind: 'reset_link' })).ok).toBe(false);
    expect((await changeMemberSignIn(joey(), 'm-joseph', { kind: 'reset_link' })).ok).toBe(false);
    expect((await changeMemberSignIn(joey(), 'm-maya', { kind: 'email', email: 'not an email' })).ok).toBe(false);
    expect((await changeMemberSignIn(joey(), 'm-maya', { kind: 'email', email: 'maya@new.example' })).ok).toBe(true);
    expect((await getAuditLog(joey()))?.[0]?.summary).toBe("Changed Maya Okafor's sign-in email");
  });
});

describe('profile links', () => {
  it('checks each kind points at its own site, https only, up to 8', () => {
    expect(linkProblems([{ kind: 'imdb', url: 'https://www.imdb.com/name/nm0000001/' }, { kind: 'website', url: 'https://maya.example' }])).toEqual([]);
    expect(linkProblems([{ kind: 'imdb', url: 'https://example.com' }])).toEqual(['The IMDb link needs to be on imdb.com.']);
    expect(linkProblems([{ kind: 'website', url: 'http://maya.example' }])).toEqual(['Use a full address starting with https:// for Website.']);
    expect(linkProblems([{ kind: 'instagram', url: 'https://evilinstagram.com/x' }])).toEqual(['The Instagram link needs to be on instagram.com.']);
    expect(linkProblems(Array.from({ length: 9 }, () => ({ kind: 'website' as const, url: 'https://a.example' })))).toContain('Add up to 8 links.');
  });

  it('saves trimmed links and drops empty rows', async () => {
    const r = await updateProfile(buildViewer('m-theo'), 'm-theo', writeFor('m-theo', { links: [{ kind: 'website', url: ' https://theo.example ' }, { kind: 'x', url: '' }] }));
    expect(r.ok && r.value.links).toEqual([{ kind: 'website', url: 'https://theo.example' }]);
    expect((await updateProfile(buildViewer('m-theo'), 'm-theo', writeFor('m-theo', { links: [{ kind: 'tiktok', url: 'https://vimeo.com/1' }] }))).ok).toBe(false);
  });

  it('reads an IMDb name ID and finds sample credits in the preview', async () => {
    expect(imdbNameId('https://www.imdb.com/name/nm0000001/?ref_=x')).toBe('nm0000001');
    expect(imdbNameId('https://www.imdb.com/title/tt0000001/')).toBeNull();
    expect((await findCredits(buildViewer('m-maya'), 'https://example.com')).ok).toBe(false);
    const found = await findCredits(buildViewer('m-maya'), 'https://m.imdb.com/name/nm0000001/');
    expect(found.ok && found.value.credits.length).toBeGreaterThan(0);
  });
});
