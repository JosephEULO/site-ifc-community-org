import { afterEach, describe, expect, it } from 'vitest';
import { BACKEND, getFeed } from '@/core/api';
import * as mock from '@/core/api/mockApi';
import { friendly, toMember, toPost, type PostRow, type ProfileRow } from './supabaseApi';
import { setSupabaseClient } from './supabaseClient';
import type { SupabaseClient } from '@supabase/supabase-js';

afterEach(() => setSupabaseClient(null));

const profile: ProfileRow = {
  id: 'u1', handle: 'mayaokafor', display_name: 'Maya Okafor', pronouns: 'she/her', location: 'Newark, NJ', bio: '',
  avatar: null, banner: { url: 'https://cdn.example/b.webp', focusX: 40, focusY: 50, zoom: 1.2 }, platform_role: 'moderator',
  open_to_collaborate: true, handle_changed_at: null, created_at: '2025-03-01T00:00:00Z',
  profile_roles: [{ role_id: 'editor', rank: 2, display_label: null }, { role_id: 'cinematographer', rank: 1, display_label: 'DP' }],
};

describe('the backend switch', () => {
  it('uses the mock backend unless VITE_BACKEND=supabase', () => {
    expect(BACKEND).toBe('mock');
    expect(getFeed).toBe(mock.getFeed);
  });
});

describe('Supabase adapter mapping', () => {
  it('turns a profile row into a member with ranked roles and framed pictures', () => {
    const m = toMember(profile);
    expect(m.roles).toEqual([{ roleId: 'cinematographer', rank: 1, displayLabel: 'DP' }, { roleId: 'editor', rank: 2 }]);
    expect(m.banner).toMatchObject({ src: 'https://cdn.example/b.webp', focusX: 40, zoom: 1.2 });
    expect(m).toMatchObject({ platformRole: 'moderator', joinedYear: 2025, handle: 'mayaokafor' });
  });

  it('turns a post row into a post with Space visibility, reactions and ordered comments', () => {
    const row: PostRow = {
      id: 'p1', author_id: 'u1', space_id: 's1', visibility: 'space', body: 'Hi', media: null, pinned: true, hidden_at: null,
      edited_at: null, created_at: '2026-11-12T00:00:00Z',
      comments: [
        { id: 'c2', author_id: 'u2', body: 'Second', created_at: '2026-11-12T02:00:00Z', edited_at: null, hidden_at: null },
        { id: 'c1', author_id: 'u2', body: 'First', created_at: '2026-11-12T01:00:00Z', edited_at: null, hidden_at: null },
      ],
      reactions: [{ profile_id: 'u2', kind: 'heart' }, { profile_id: 'u3', kind: 'heart' }],
    };
    const p = toPost(row);
    expect(p.visibility).toEqual({ kind: 'space', spaceId: 's1' });
    expect(mock.reactionCount(p, 'heart')).toBe(2);
    expect(p.comments.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(p.pinned).toBe(true);
  });

  it('words a database refusal for people', () => {
    expect(friendly({ message: 'new row violates row-level security policy for table "posts"', details: '', hint: '', code: '42501', name: 'PostgrestError' } as never)).toBe("You can't do that here.");
    expect(friendly({ message: 'Only the community super-admin can review Lab applications.', details: '', hint: '', code: 'P0001', name: 'PostgrestError' } as never)).toMatch(/super-admin/);
  });

  it('reports an edit the access rules filtered out, instead of pretending it worked', async () => {
    const { editComment } = await import('./supabaseApi');
    const chain = { update: () => chain, eq: () => chain, select: async () => ({ data: [], error: null }) };
    setSupabaseClient({ from: () => chain } as unknown as SupabaseClient);
    expect(await editComment(mock.buildViewer('m-maya'), 'p1', 'c1', 'New words')).toEqual({ ok: false, errors: ['You can only edit your own comments.'] });
  });
});

describe('profile pages and the signed-in viewer on Supabase', () => {
  it('maps a visitor’s card from profile_page() without inventing the rest', async () => {
    const { getProfilePage } = await import('./supabaseApi');
    const card = { id: 'u1', handle: 'mayaokafor', display_name: 'Maya Okafor', avatar: null, platform_role: 'member', profile_roles: [{ role_id: 'cinematographer', rank: 1, display_label: null }] };
    const calls: unknown[] = [];
    setSupabaseClient({ rpc: async (name: string, args: unknown) => { calls.push([name, args]); return { data: { full: false, membersOnly: true, profile: card }, error: null }; } } as unknown as SupabaseClient);
    const page = (await getProfilePage(mock.buildViewer(null), '@mayaokafor'))!;
    expect(calls).toEqual([['profile_page', { h: 'mayaokafor' }]]);
    expect(page).toMatchObject({ full: false, membersOnly: true });
    expect(page.member).toMatchObject({ displayName: 'Maya Okafor', cardOnly: true, bio: '', location: '', openToCollaborate: false, joinedYear: 0 });
    expect(page.member.roles).toEqual([{ roleId: 'cinematographer', rank: 1 }]);
  });

  it('asks for author cards only in the feed', async () => {
    let select = '';
    const chain = { select: (s: string) => { select = s; return chain; }, order: () => chain, limit: () => chain, eq: () => chain, returns: async () => ({ data: [], error: null }) };
    setSupabaseClient({ from: () => chain } as unknown as SupabaseClient);
    await (await import('./supabaseApi')).getFeed(mock.buildViewer(null));
    expect(select).toContain('author:profiles!posts_author_id_fkey(id, handle, display_name, avatar, platform_role, profile_roles(*))');
  });

  it('is a visitor when signed out or deleted, and reads Lab membership from the Spaces', async () => {
    const { getSessionViewer } = await import('./supabaseApi');
    setSupabaseClient({ auth: { getUser: async () => ({ data: { user: null } }) } } as unknown as SupabaseClient);
    expect(await getSessionViewer()).toEqual({ member: null, spaceIds: [], labApplication: 'not_applied' });

    const rows: Record<string, unknown> = {
      profiles: { ...profile, deleted_at: null },
      space_members: [{ space_id: 's-lounge', space: { kind: 'lounge' } }, { space_id: 's-lab', space: { kind: 'lab' } }],
      lab_applications: { status: 'pending' },
    };
    const table = (name: string) => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: rows[name], error: null }), returns: async () => ({ data: rows[name], error: null }) };
      return chain;
    };
    setSupabaseClient({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) }, from: table } as unknown as SupabaseClient);
    const v = await getSessionViewer();
    expect(v.member?.handle).toBe('mayaokafor');
    expect(v.spaceIds).toEqual(['s-lounge', 's-lab']);
    expect(v.labApplication).toBe('approved');
    rows.profiles = { ...profile, deleted_at: '2026-11-12T00:00:00Z' };
    expect((await getSessionViewer()).member).toBeNull();
  });
});
