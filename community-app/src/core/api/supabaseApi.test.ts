import { afterEach, describe, expect, it } from 'vitest';
import { BACKEND, getFeed } from '@/core/api';
import * as mock from '@/core/api/mockApi';
import { friendly, POST_SELECT, toMember, toPost, type PostRow, type ProfileRow } from './supabaseApi';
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

describe('Admin > Members on Supabase', () => {
  it('lists everyone from the database, including a member added by staff who has not signed in yet', async () => {
    const { listAllMembers } = await import('./supabaseApi');
    let table = '';
    const added = { ...profile, id: 'u9', handle: 'tonytiger', display_name: 'Tony TIGER' };
    const chain = { select: () => chain, order: async () => ({ data: [profile, added], error: null }) };
    setSupabaseClient({ from: (t: string) => { table = t; return chain; } } as unknown as SupabaseClient);
    const admin = mock.buildViewer('m-joseph');
    expect(admin.member?.platformRole).toBe('super_admin');
    expect((await listAllMembers(admin))?.map((m) => m.handle)).toEqual(['mayaokafor', 'tonytiger']);
    expect(table).toBe('profiles');
    expect(await listAllMembers(mock.buildViewer('m-maya'))).toBeNull();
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
    expect(select).toContain('author:profiles!posts_author_id_fkey(id, handle, display_name, avatar, platform_role, is_ai, ai_tag, profile_roles(*))');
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

describe('milestone 3 on Supabase', () => {
  it('maps tags so only tagged, unremoved handles link', async () => {
    const { toTags } = await import('./supabaseApi');
    const { taggedHandles } = await import('./mockApi');
    const tags = toTags([
      { profile_id: 'u2', comment_id: null, removed_at: null, profile: { handle: 'rosadelgado' } },
      { profile_id: 'u3', comment_id: null, removed_at: '2026-11-12T00:00:00Z', profile: { handle: 'theomarsh' } },
      { profile_id: 'u4', comment_id: 'c1', removed_at: null, profile: { handle: 'junepark' } },
    ]);
    const post = { tags } as Parameters<typeof taggedHandles>[0];
    expect(taggedHandles(post)).toEqual(['rosadelgado']);
    expect(taggedHandles(post, 'c1')).toEqual(['junepark']);
  });

  it('maps notifications without naming moderators, and the moderation queue and invite links', async () => {
    const { toNotification, toModerationItem, toInvite } = await import('./supabaseApi');
    const card = { id: 'u2', handle: 'rosadelgado', display_name: 'Rosa Delgado', avatar: null, platform_role: 'member' as const, profile_roles: [] };
    expect(toNotification({ id: 7, kind: 'report_outcome', created_at: 'x', read_at: null, reaction: null, detail: 'hidden', comment_id: null, actor: card, post: { id: 'p1', body: '**Bold** words', space: null }, comment: null, space: null }))
      .toEqual({ id: '7', kind: 'report_outcome', createdAt: 'x', read: false, post: { id: 'p1', excerpt: 'Bold words' }, outcome: 'hidden' });
    expect(toNotification({ id: 8, kind: 'reaction', created_at: 'x', read_at: 'y', reaction: 'heart', detail: null, comment_id: null, actor: card, post: null, comment: null, space: null }))
      .toMatchObject({ read: true, reaction: 'heart', actor: { displayName: 'Rosa Delgado' } });
    expect(toModerationItem({ reportId: 'r1', postId: 'p1', commentId: null, spaceId: 's1', spaceName: 'Crew Call', spaceSlug: 'crew-call', author: card, body: 'Hi', hasMedia: false, hidden: false, createdAt: 'a', firstReportedAt: 'b', reports: [] }))
      .toMatchObject({ reportId: 'r1', space: { name: 'Crew Call' }, author: { handle: 'rosadelgado' } });
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const row = { id: 'i1', space_id: 's1', token_hint: 'ab12', created_at: 'a', expires_at: future, max_uses: 2, use_count: 0, revoked_at: null, creator: null };
    expect(toInvite(row).status).toBe('active');
    expect(toInvite({ ...row, use_count: 2 }).status).toBe('used_up');
    expect(toInvite({ ...row, expires_at: '2020-01-01T00:00:00Z' }).status).toBe('expired');
    expect(toInvite({ ...row, revoked_at: 'z' }).status).toBe('revoked');
  });

  it('calls the database functions for invites, reports and the member directory', async () => {
    const { acceptSpaceInvite, previewSpaceInvite, reportContent, getSpaceMembers } = await import('./supabaseApi');
    const calls: [string, unknown][] = [];
    const answers: Record<string, unknown> = {
      accept_space_invite: { spaceId: 's1', slug: 'crew-call', name: 'Crew Call', alreadyMember: false },
      space_invite_preview: { status: 'expired' }, report_content: 'r1', find_members: null,
    };
    setSupabaseClient({ rpc: async (name: string, args: unknown) => { calls.push([name, args]); return { data: answers[name], error: null }; } } as unknown as SupabaseClient);
    expect(await acceptSpaceInvite(mock.buildViewer('m-maya'), 'tok')).toEqual({ ok: true, value: answers.accept_space_invite });
    expect(await previewSpaceInvite(mock.buildViewer(null), 'tok')).toEqual({ status: 'expired' });
    expect(await reportContent(mock.buildViewer('m-maya'), { postId: 'p1', reason: 'spam' })).toEqual({ ok: true, value: true });
    expect(await reportContent(mock.buildViewer('m-maya'), { postId: 'p1', reason: 'other' })).toMatchObject({ ok: false });
    expect(await getSpaceMembers(mock.buildViewer('m-maya'), 's9')).toBeNull();
    expect(calls).toEqual([
      ['accept_space_invite', { token: 'tok' }], ['space_invite_preview', { token: 'tok' }],
      ['report_content', { post: 'p1', reason: 'spam', note: '', comment: null }], ['find_members', { space: 's9' }],
    ]);
  });
});

describe('milestone 5 on Supabase: Indie Film Lab', () => {
  it('maps the decision log: before and after, actor names, the message, internal notes (Super Admin only) and "invited by"', async () => {
    const { toApplication } = await import('./supabaseApi');
    const app = toApplication({
      id: 'a1', profile_id: 'u1', status: 'approved', answers: {} as never, reviewer_message: 'Welcome in.', submitted_at: 's', updated_at: 'u',
      invited_by: 'u9', inviter: { id: 'u9', display_name: 'Luis Ferreira' },
      lab_application_events: [
        { id: 2, at: '2026-11-13T02:00:00Z', actor_id: 'j', action: 'approved', note: 'Welcome in.', from_status: 'pending', to_status: 'approved', actor: { display_name: 'Joseph Eulo' }, lab_application_notes: { note: 'Pair with Rosa.' } },
        { id: 1, at: '2026-11-13T01:00:00Z', actor_id: 'u1', action: 'submitted', note: null, from_status: null, to_status: 'pending', actor: { display_name: 'Maya Okafor' }, lab_application_notes: [] },
      ],
    });
    expect(app.invitedBy).toEqual({ id: 'u9', displayName: 'Luis Ferreira' });
    expect(app.history).toEqual([
      { at: '2026-11-13T01:00:00Z', actorId: 'u1', action: 'submitted', actorName: 'Maya Okafor', fromStatus: null, toStatus: 'pending' },
      { at: '2026-11-13T02:00:00Z', actorId: 'j', action: 'approved', actorName: 'Joseph Eulo', note: 'Welcome in.', internalNote: 'Pair with Rosa.', fromStatus: 'pending', toStatus: 'approved' },
    ]);
  });

  it('sends the invite and the internal note to the database functions, with the same signatures as the mock', async () => {
    const { submitApplication, reviewApplication } = await import('./supabaseApi');
    const calls: [string, unknown][] = [];
    const chain = { select: () => chain, eq: () => chain, single: async () => ({ data: { id: 'a1', profile_id: 'u1', status: 'pending', answers: {}, reviewer_message: null, submitted_at: 's', updated_at: 'u', lab_application_events: [] }, error: null }) };
    setSupabaseClient({
      rpc: (name: string, args: unknown) => { calls.push([name, args]); return { single: async () => ({ data: { id: 'a1' }, error: null }), then: (ok: (v: unknown) => void) => ok({ error: null }) }; },
      from: () => chain,
    } as unknown as SupabaseClient);
    const viewer = mock.buildViewer('m-maya');
    const answers = { background: 'b', goals: 'g', workLink: '', feedback: 'f', interests: ['Workshops'], agreement: true };
    expect((await submitApplication(viewer, answers, 'tok')).ok).toBe(true);
    expect((await submitApplication(viewer, answers)).ok).toBe(true);
    expect((await reviewApplication(mock.buildViewer('m-joseph'), 'a1', 'decline', 'Not this time.', 'Revisit in spring.')).ok).toBe(true);
    expect(calls).toEqual([
      ['submit_lab_application', { answers, invite: 'tok' }],
      ['submit_lab_application', { answers }],
      ['review_lab_application', { application: 'a1', decision: 'decline', note: 'Not this time.', internal_note: 'Revisit in spring.' }],
    ]);
  });

  it('reads the email outbox and labels it "Not connected yet: Resend"; only the Super Admin asks', async () => {
    const { getLabEmails, getEmailDelivery, listApplications } = await import('./supabaseApi');
    let table = '';
    const chain = {
      select: () => chain, eq: () => chain, order: () => chain,
      returns: async () => ({ data: [{ id: 5, template: 'lab_info_requested', application_id: 'a1', data: { firstName: 'Maya', message: 'Add a link.' }, status: 'queued', created_at: 'c', sent_at: null, recipient: { id: 'u1', display_name: 'Maya Okafor' } }], error: null }),
    };
    setSupabaseClient({ from: (name: string) => { table = name; return chain; } } as unknown as SupabaseClient);
    expect(getEmailDelivery()).toMatchObject({ connected: false, label: expect.stringContaining('Not connected yet: Resend') });
    expect(await getLabEmails(mock.buildViewer('m-maya'), 'a1')).toBeNull();
    expect(await listApplications(mock.buildViewer('m-maya'))).toBeNull();
    expect(await getLabEmails(mock.buildViewer('m-joseph'), 'a1')).toEqual([
      { id: '5', template: 'lab_info_requested', applicationId: 'a1', data: { firstName: 'Maya', message: 'Add a link.' }, status: 'queued', createdAt: 'c', recipient: { id: 'u1', displayName: 'Maya Okafor' } },
    ]);
    expect(table).toBe('email_outbox');
  });

  it('maps a Lab invite preview to "opens the application, invited by"', async () => {
    const { previewSpaceInvite } = await import('./supabaseApi');
    setSupabaseClient({ rpc: async () => ({ data: { status: 'active', spaceId: 's-lab', slug: 'lab', name: 'Indie Film Lab', tagline: 't', visibility: 'application', alreadyMember: false, kind: 'lab', invitedBy: 'Luis Ferreira' }, error: null }) } as unknown as SupabaseClient);
    expect(await previewSpaceInvite(mock.buildViewer('m-maya'), 'tok')).toMatchObject({ status: 'active', lab: { invitedBy: 'Luis Ferreira' } });
  });
});

describe('the feed query (staging, 2026-11-14: the Lounge and the feed wouldn’t load)', () => {
  it('names which link to follow from posts to comments, since posts.best_answer_id links them too', () => {
    expect(POST_SELECT).toContain('comments!comments_post_id_fkey(');
    expect(POST_SELECT).not.toMatch(/(^|[\s,])comments\(/);
  });
});

describe('joining a Space on Supabase (staging, 2026-11-16: "duplicate key value violates unique constraint space_members_pkey")', () => {
  const spaceRow = { id: 's1', slug: 'sound', name: 'Sound', tagline: '', description: '', visibility: 'open', accent: 'tungsten', cover: null, icon: null };
  const client = (insertError: { code: string; message: string } | null) => {
    const spaces = { select: () => spaces, eq: () => spaces, single: async () => ({ data: spaceRow, error: null }) };
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from: (name: string) => (name === 'space_members' ? { insert: async () => ({ error: insertError }) } : spaces),
    } as unknown as SupabaseClient;
  };

  it('counts joining a Space you are already in as joined', async () => {
    const { joinSpace } = await import('./supabaseApi');
    setSupabaseClient(client({ code: '23505', message: 'duplicate key value violates unique constraint "space_members_pkey"' }));
    const r = await joinSpace(mock.buildViewer('m-maya'), 's1');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.slug).toBe('sound');
  });

  it('still explains a real refusal', async () => {
    const { joinSpace } = await import('./supabaseApi');
    setSupabaseClient(client({ code: '42501', message: 'new row violates row-level security policy for table "space_members"' }));
    expect(await joinSpace(mock.buildViewer('m-maya'), 's1')).toEqual({ ok: false, errors: ['This Space is invite only.'] });
  });
});

describe('locations on Supabase (file 46)', () => {
  it('never asks profiles for every column, and takes each location from profile_locations', async () => {
    const { listAllMembers, PROFILE_SELECT } = await import('./supabaseApi');
    expect(PROFILE_SELECT).not.toMatch(/\*,|location/);
    const { location: _hidden, ...row } = profile;
    const chain = { select: (cols: string) => { expect(cols).toBe(PROFILE_SELECT); return chain; }, order: async () => ({ data: [row], error: null }) };
    const asked: unknown[] = [];
    setSupabaseClient({
      from: () => chain,
      rpc: async (name: string, args: unknown) => { asked.push([name, args]); return { data: [{ id: 'u1', location: '' }], error: null }; },
    } as unknown as SupabaseClient);
    const [maya] = (await listAllMembers(mock.buildViewer('m-joseph'))) ?? [];
    expect(asked).toEqual([['profile_locations', { ids: ['u1'] }]]);
    expect(maya?.location).toBe('');
  });
});

describe('paging on Supabase (code check M7)', () => {
  it('reads the member directory 500 at a time until a short page', async () => {
    const { getMembers } = await import('./supabaseApi');
    const card = (i: number) => ({ id: `u${i}`, handle: `h${i}`, display_name: `Member ${i}`, avatar: null, profile_roles: [] });
    const calls: Record<string, unknown>[] = [];
    setSupabaseClient({
      rpc: async (_name: string, args: Record<string, unknown>) => {
        calls.push(args);
        const skip = Number(args.skip ?? 0);
        return { data: Array.from({ length: skip ? 3 : 500 }, (_, i) => card(skip + i)), error: null };
      },
    } as unknown as SupabaseClient);
    expect(await getMembers({})).toHaveLength(503);
    expect(calls.map((c) => c.skip)).toEqual([undefined, 500]);
  });

  it('asks for unpinned posts after the last one shown, by time and id, and counts the rows sent', async () => {
    const { getOlderPosts } = await import('./supabaseApi');
    const asked: string[] = [];
    const rows = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, created_at: '2026-10-01T00:00:00+00:00', author: null }));
    const chain = {
      select: () => chain, order: (col: string) => { asked.push(`order ${col}`); return chain; },
      eq: (col: string, v: unknown) => { asked.push(`${col}=${String(v)}`); return chain; },
      or: (f: string) => { asked.push(`or ${f}`); return chain; },
      limit: () => chain,
      returns: async () => ({ data: rows, error: null }),
    };
    setSupabaseClient({ from: () => chain } as unknown as SupabaseClient);
    const page = await getOlderPosts(mock.buildViewer('m-maya'), 's1', { at: '2026-11-01T00:00:00+00:00', id: 'abc' });
    expect(asked).toEqual(['pinned=false', 'or created_at.lt."2026-11-01T00:00:00+00:00",and(created_at.eq."2026-11-01T00:00:00+00:00",id.lt.abc)',
      'order created_at', 'order id', 'space_id=s1']);
    // Every row lost its author, yet there may be more: the 50 rows the database sent decide it.
    expect(page).toEqual({ items: [], more: true, next: { at: '2026-10-01T00:00:00+00:00', id: 'p49' } });
  });
});
