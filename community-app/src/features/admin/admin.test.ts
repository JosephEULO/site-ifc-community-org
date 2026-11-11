import { describe, expect, it } from 'vitest';
import {
  addRole, buildViewer, createPost, getAdminSettings, getAuditLog, getEvents, getFeed, getMembers, getProjects,
  getSpace, getSpaceEvents, getSpaceMembers, listAllMembers, reviewApplication, setCommunityModule, setRoleRetired,
  setSpaceModule, submitApplication, updateProfile, updateSpaceSettings, applyState,
} from '@/core/api/mockApi';
import { LAB_SPACE_ID } from '@/core/api/seed';
import { getRole, roles, roleSelectionSchema } from '@/core/taxonomy';
import { visibleModules } from '@/core/modules/registry';
import type { LabAnswers } from '@/core/types';

const admin = () => buildViewer('m-joseph');
const answers: LabAnswers = {
  background: 'I have directed three short films with friends and edited a local band video last spring.',
  goals: 'Finish a five minute short for a Lab challenge and learn to light a night exterior on a budget.',
  workLink: '', feedback: 'I like notes that are specific and kind, and I try to give them the same way in return.',
  interests: ['Workshops'], agreement: true,
};

describe('super-admin tools (data layer)', () => {
  it('refuses every admin read and write for anyone but the super-admin', async () => {
    for (const id of [null, 'm-maya', 'm-theo', 'm-rosa', 'm-sam']) {
      const v = buildViewer(id);
      expect(await getAdminSettings(v)).toBeNull();
      expect(await getAuditLog(v)).toBeNull();
      expect(await listAllMembers(v)).toBeNull();
      expect((await setCommunityModule(v, 'events', false)).ok).toBe(false);
      expect((await setSpaceModule(v, 'space-crew', 'activity', false)).ok).toBe(false);
      expect((await updateSpaceSettings(v, 'space-crew', { name: 'Hacked' })).ok).toBe(false);
      expect((await addRole(v, { label: 'Drone Operator', categoryId: 'filmmaker', aliases: '', portfolioSections: ['demo-reel'] })).ok).toBe(false);
      expect((await setRoleRetired(v, 'gaffer', true)).ok).toBe(false);
    }
    // A forged admin role in the viewer object is ignored too.
    const real = buildViewer('m-sam');
    const forged = { ...real, member: { ...real.member!, platformRole: 'super_admin' as const } };
    expect((await setCommunityModule(forged, 'events', false)).ok).toBe(false);
    expect((await getEvents()).length).toBeGreaterThan(0);
  });

  it('switching a module off hides it without deleting anything', async () => {
    const before = (await getEvents()).length;
    expect((await setCommunityModule(admin(), 'events', false)).ok).toBe(true);
    expect(await getEvents()).toEqual([]);
    expect(await getSpaceEvents(LAB_SPACE_ID)).toEqual([]);
    expect(visibleModules(buildViewer('m-maya')).map((m) => m.id)).not.toContain('events');
    expect((await setCommunityModule(admin(), 'events', true)).ok).toBe(true);
    expect((await getEvents()).length).toBe(before);

    await setCommunityModule(admin(), 'projects', false);
    expect(await getProjects()).toEqual([]);
    await setCommunityModule(admin(), 'members', false);
    expect(await getMembers()).toEqual([]);
    expect((await listAllMembers(admin()))?.length).toBeGreaterThan(5);
  });

  it('pausing Lab applications stops new ones but keeps the queue and info requests working', async () => {
    await setCommunityModule(admin(), 'lab_applications', false);
    const maya = buildViewer('m-maya');
    expect(applyState(maya)).toBe('closed');
    expect((await submitApplication(maya, answers)).ok).toBe(false);
    // June was asked for more information before the pause and can still answer.
    expect(applyState(buildViewer('m-june'))).toBe('can-resubmit');
    expect((await submitApplication(buildViewer('m-june'), { ...answers, workLink: 'https://example.com/june' })).ok).toBe(true);
    // Approvals still happen only by hand.
    expect((await reviewApplication(admin(), 'app-theo', 'approve')).ok).toBe(true);
    expect(buildViewer('m-theo').spaceIds).toContain(LAB_SPACE_ID);
  });

  it('per-Space switches hide that Space’s activity, events and member list', async () => {
    const maya = buildViewer('m-maya'); // member of Crew Call
    const crewPostsBefore = (await getFeed(maya, 'space-crew')).length;
    expect(crewPostsBefore).toBeGreaterThan(0);
    await setSpaceModule(admin(), 'space-crew', 'activity', false);
    expect(await getFeed(maya, 'space-crew')).toEqual([]);
    expect((await getFeed(maya)).some((i) => i.post.spaceId === 'space-crew')).toBe(false);
    expect((await getSpace(maya, 'crew-call'))?.canParticipate).toBe(false);
    expect((await createPost(maya, { body: 'Anyone have a C-stand?', audience: 'space-crew' })).ok).toBe(false);
    await setSpaceModule(admin(), 'space-crew', 'activity', true);
    expect((await getFeed(maya, 'space-crew')).length).toBe(crewPostsBefore);

    await setSpaceModule(admin(), 'space-crew', 'members_list', false);
    expect(await getSpaceMembers(maya, 'space-crew')).toBeNull();
    expect(await getSpaceMembers(admin(), 'space-crew')).not.toBeNull();
  });

  it('edits Space settings with validation, and keeps the Lab application only', async () => {
    const ok = await updateSpaceSettings(admin(), 'space-writers', { name: 'Writers’ Table', moderatorIds: ['m-maya'] });
    expect(ok.ok).toBe(true);
    expect((await getSpace(buildViewer('m-maya'), 'writers-room'))?.space.name).toBe('Writers’ Table');
    expect((await updateSpaceSettings(admin(), LAB_SPACE_ID, { visibility: 'public' })).ok).toBe(false);
    expect((await updateSpaceSettings(admin(), 'space-crew', { visibility: 'application' })).ok).toBe(false);
    expect((await updateSpaceSettings(admin(), 'space-crew', { name: 'X' })).ok).toBe(false);
    expect((await updateSpaceSettings(admin(), 'space-crew', { moderatorIds: ['m-nobody'] })).ok).toBe(false);
    // Making a public Space private hides it from people outside it.
    expect((await updateSpaceSettings(admin(), 'space-crew', { visibility: 'private' })).ok).toBe(true);
    expect(await getSpace(buildViewer('m-theo'), 'crew-call')).toBeNull();
    expect(await getSpace(buildViewer('m-maya'), 'crew-call')).not.toBeNull();
  });

  it('adds a role members can choose, and retires roles without taking them from holders', async () => {
    const added = await addRole(admin(), { label: 'Drone Operator', categoryId: 'filmmaker', aliases: 'UAV pilot, aerial', portfolioSections: ['demo-reel', 'equipment'] });
    expect(added.ok).toBe(true);
    expect(getRole('drone-operator')).toMatchObject({ label: 'Drone Operator', active: true, aliases: ['uav pilot', 'aerial'] });
    expect(roleSelectionSchema.safeParse([{ roleId: 'drone-operator', rank: 1 }]).success).toBe(true);
    expect((await addRole(admin(), { label: 'drone operator', categoryId: 'filmmaker', aliases: '', portfolioSections: ['demo-reel'] })).ok).toBe(false);
    expect((await addRole(admin(), { label: 'Grip', categoryId: 'filmmaker', aliases: '', portfolioSections: [] })).ok).toBe(false);

    // Maya's primary role is retired: nobody new can choose it, but she keeps it and can still save.
    const maya = buildViewer('m-maya').member!;
    const mayaPrimary = maya.roles.find((r) => r.rank === 1)!.roleId;
    expect((await setRoleRetired(admin(), mayaPrimary, true)).ok).toBe(true);
    expect(roles.find((r) => r.id === mayaPrimary)?.active).toBe(false);
    expect(roleSelectionSchema.safeParse([{ roleId: mayaPrimary, rank: 1 }]).success).toBe(false);
    const save = await updateProfile(buildViewer('m-maya'), 'm-maya', {
      displayName: maya.displayName, handle: maya.handle, pronouns: maya.pronouns, location: maya.location, bio: maya.bio,
      openToCollaborate: maya.openToCollaborate, roles: maya.roles, portfolio: {},
    });
    expect(save.ok).toBe(true);
    expect((await setRoleRetired(admin(), mayaPrimary, false)).ok).toBe(true);
    expect(roles.find((r) => r.id === mayaPrimary)?.active).toBe(true);
  });

  it('logs every change and every Lab decision in one audit log', async () => {
    await setCommunityModule(admin(), 'talent', false);
    await updateSpaceSettings(admin(), 'space-actors', { tagline: 'Self-tapes, sides and support.' });
    await setRoleRetired(admin(), 'background', true);
    await reviewApplication(admin(), 'app-nia', 'decline', 'Not this round.');
    const log = (await getAuditLog(admin()))!;
    const summaries = log.map((r) => r.summary);
    expect(summaries).toEqual(expect.arrayContaining(['Turned off Talent Pool', "Updated Actors' Studio", 'Retired the role Background Performer', 'Declined a Lab application']));
    expect(log.every((r) => r.actor !== undefined)).toBe(true);
    expect(log.find((r) => r.summary === 'Turned off Talent Pool')?.actor?.id).toBe('m-joseph');
    // Newest first.
    expect([...log].sort((a, b) => b.at.localeCompare(a.at)).map((r) => r.id)).toEqual(log.map((r) => r.id));
  });
});
