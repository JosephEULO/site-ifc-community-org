/**
 * Independent Crews in the preview (Joey, Dec 2, 2026): the switch starts off and only the Super Admin sees crews then;
 * a new crew waits for approval; the leads run joining, gear, the area and the calendar; "Crews near you" uses only the
 * city on the member's profile; Remote OK roles reach everyone.
 */
import { describe, expect, it } from 'vitest';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { communityStore } from '@/core/api/communityStore';
import {
  CREW_ROLES, CREW_ROLE_GROUPS, addCrewGear, answerCrewRequest, askToJoin, changeCrewGear, createCrew, crewsLookingFor, decideCrew, editCrew, fourteenDays, getCrew,
  handOverCrew, inviteToCrew, listCrews, removeCrewMember, saveCrew, setCrewAvailability, setCrewMemberRole, setCrewShootDay,
} from '.';
import { placeParts } from './mock';

const admin = () => buildViewer('m-joseph');
const maya = () => buildViewer('m-maya');
const luis = () => buildViewer('m-luis');
const sam = () => buildViewer('m-sam');
const on = () => adminStore.setModule('independent_crews', true);

describe('crews in the preview', () => {
  it('has Joey’s roles in six groups, every role in exactly one', () => {
    expect(CREW_ROLES).toHaveLength(19);
    const grouped = CREW_ROLE_GROUPS.flatMap((g) => g.roles);
    expect([...grouped].sort()).toEqual([...CREW_ROLES].sort());
    expect(CREW_ROLE_GROUPS.map((g) => g.id)).toEqual(['story', 'camera', 'sound', 'art', 'post', 'cast']);
    expect(fourteenDays('2026-12-30')).toHaveLength(14);
    expect(fourteenDays('2026-12-30')[2]).toBe('2027-01-01');
  });

  it('starts off: members see nothing and cannot start a crew; the Super Admin still can', async () => {
    expect(MODULES_OFF_BY_DEFAULT.has('independent_crews')).toBe(true);
    expect(adminStore.isModuleOn('independent_crews')).toBe(false);
    expect(await listCrews(maya())).toEqual([]);
    expect(await getCrew(maya(), 'union-avenue-crew')).toBeNull();
    expect(await createCrew(maya(), { name: 'Brick City', tagline: '', about: '', homeBase: '', workMode: 'in_person', openRoles: [], invites: [] }))
      .toEqual({ ok: false, errors: ['Independent Crews are switched off right now.'] });
    expect((await listCrews(admin())).map((c) => c.name)).toEqual(['Anywhere Post', 'Kings County Shorts', 'Union Avenue Crew']);
    expect((await listCrews(admin(), 'pending')).map((c) => c.name)).toEqual(['Hudson Line Films']);
  });

  it('cards show home base or Remote · Anywhere, faces Producer first, open roles with Remote OK', async () => {
    on();
    const list = await listCrews(maya());
    const union = list.find((c) => c.slug === 'union-avenue-crew')!;
    expect(union).toMatchObject({ homeBase: 'Elizabeth, New Jersey', workMode: 'in_person', memberCount: 3, openRoles: ['cinematographer', 'editor'], remoteRoles: ['editor'], myRole: null });
    expect(union.faces[0]).toMatchObject({ id: 'm-luis', crewRole: 'producer' });
    const post = list.find((c) => c.slug === 'anywhere-post')!;
    expect(post).toMatchObject({ workMode: 'remote', homeBase: '' });
    expect((await listCrews(maya(), 'remote')).map((c) => c.slug)).toEqual(['anywhere-post', 'kings-county-shorts', 'union-avenue-crew']);
  });

  it('a new crew waits for approval, only its Producer sees it, and approving it sends the invites', async () => {
    on();
    const r = await createCrew(maya(), {
      name: 'Brick City Camera Co.', tagline: 'Newark night shoots', about: '', homeBase: 'Newark, NJ', workMode: 'both',
      openRoles: [{ crewRole: 'editor', remoteOk: true }], invites: [{ profileId: 'm-luis', crewRole: 'gaffer_grip', standing: 'member', guestFor: '' }],
    });
    expect(r.ok && r.value).toMatchObject({ slug: 'brick-city-camera-co', status: 'pending' });
    const id = r.ok ? r.value.id : '';
    expect((await listCrews(maya())).find((c) => c.id === id)).toMatchObject({ status: 'pending', myRole: { crewRole: 'producer' } });
    expect(await getCrew(luis(), 'brick-city-camera-co')).toBeNull();
    expect(await askToJoin(luis(), id, { crewRole: 'editor', standing: 'member', guestFor: '', message: '' })).toEqual({ ok: false, errors: ["That crew isn't here."] });
    expect(await decideCrew(maya(), id, 'approved')).toEqual({ ok: false, errors: ['Only the Super Admin decides on crews.'] });
    expect(await decideCrew(admin(), id, 'approved', 'Welcome!')).toEqual({ ok: true, value: true });
    const page = await getCrew(maya(), id);
    expect(page).toMatchObject({ status: 'approved', spaceSlug: 'crew-brick-city-camera-co' });
    expect(communityStore.notifications('m-maya').some((n) => n.kind === 'crew' && n.detail === 'approved' && n.link === '/crews/brick-city-camera-co')).toBe(true);
    expect(communityStore.notifications('m-luis').some((n) => n.kind === 'crew' && n.detail === 'invite')).toBe(true);
  });

  it('a member asks to join; a Co-lead accepts; the open role closes', async () => {
    on();
    expect(await askToJoin(maya(), 'crew-union-ave', { crewRole: 'cinematographer', standing: 'guest', guestFor: '', message: '' }))
      .toEqual({ ok: false, errors: ['Say which project or challenge a guest joins for.'] });
    const ask = await askToJoin(maya(), 'crew-union-ave', { crewRole: 'cinematographer', standing: 'member', guestFor: '', message: 'I light nights.' });
    expect(ask.ok).toBe(true);
    const asIs = await getCrew(maya(), 'union-avenue-crew');
    expect(asIs!.viewer.request).toMatchObject({ kind: 'join', crewRole: 'cinematographer' });
    expect(asIs!.gear).toBeUndefined();
    const lead = await getCrew(sam(), 'union-avenue-crew');
    expect(lead!.requests).toHaveLength(1);
    expect(await answerCrewRequest(sam(), lead!.requests![0]!.id, 'accepted')).toEqual({ ok: true, value: true });
    const after = await getCrew(maya(), 'union-avenue-crew');
    expect(after!.viewer).toMatchObject({ member: true, crewRole: 'cinematographer' });
    expect(after!.openRoles).toEqual(['editor']);
    expect(after!.gear).toBeDefined();
  });

  it('gear signs out with what it is for and back in; the calendar keeps marks and shoot days', async () => {
    on();
    const g = await addCrewGear(sam(), 'crew-union-ave', { item: 'Sennheiser MKH 416', notes: '' });
    expect(g.ok).toBe(true);
    const gearId = g.ok ? g.value : '';
    expect(await changeCrewGear(luis(), gearId, { action: 'sign_out', outFor: '' })).toEqual({ ok: false, errors: ['Say which project or challenge the gear is for.'] });
    expect(await changeCrewGear(luis(), gearId, { action: 'sign_out', outFor: 'Garage night shoot' })).toEqual({ ok: true, value: true });
    let page = await getCrew(luis(), 'crew-union-ave');
    expect(page!.gear!.find((x) => x.id === gearId)).toMatchObject({ outTo: { id: 'm-luis' }, outFor: 'Garage night shoot', canSignIn: true });
    expect(await changeCrewGear(luis(), gearId, { action: 'sign_in' })).toEqual({ ok: true, value: true });
    const day = page!.calendar!.from;
    expect(await setCrewAvailability(luis(), 'crew-union-ave', day, 'busy')).toEqual({ ok: true, value: true });
    expect(await setCrewShootDay(buildViewer('m-nia'), 'crew-union-ave', day, true, 'x')).toEqual({ ok: false, errors: ['Only the Producer or a Co-lead can do that.'] });
    expect(await setCrewShootDay(luis(), 'crew-union-ave', day, true, 'Pickups')).toEqual({ ok: true, value: true });
    page = await getCrew(luis(), 'crew-union-ave');
    expect(page!.calendar!.days).toContainEqual({ profileId: 'm-luis', day, status: 'busy' });
    expect(page!.calendar!.shootDays).toContainEqual({ day, note: 'Pickups' });
  });

  it('only the Producer names a Co-lead, by invite or by a change of standing (Code check M1)', async () => {
    on();
    const sam = buildViewer('m-sam');
    const ask = { profileId: 'm-dev', crewRole: 'editor' as const, standing: 'co_lead' as const, guestFor: '', message: '' };
    expect(await inviteToCrew(sam, 'crew-union-ave', ask)).toEqual({ ok: false, errors: ['Only the Producer can make someone a Co-lead.'] });
    expect((await inviteToCrew(sam, 'crew-union-ave', { ...ask, standing: 'member' })).ok).toBe(true);
    expect(await setCrewMemberRole(sam, 'crew-union-ave', 'm-nia', { standing: 'co_lead' })).toEqual({ ok: false, errors: ['Only the Producer can make or unmake a Co-lead.'] });
  });

  it('the Producer hands over and stays as a Co-lead; the Producer cannot leave without handing over', async () => {
    on();
    expect(await removeCrewMember(luis(), 'crew-union-ave', 'm-luis')).toEqual({ ok: false, errors: ['Hand the crew to another member before you leave.'] });
    expect(await handOverCrew(sam(), 'crew-union-ave', 'm-nia')).toEqual({ ok: false, errors: ['Only the Producer can hand the crew over.'] });
    expect(await handOverCrew(luis(), 'crew-union-ave', 'm-sam', 'gaffer_grip')).toEqual({ ok: true, value: true });
    const page = await getCrew(luis(), 'crew-union-ave');
    expect(page!.members.find((m) => m.member.id === 'm-luis')).toMatchObject({ crewRole: 'gaffer_grip', standing: 'co_lead' });
    expect(page!.members.find((m) => m.member.id === 'm-sam')).toMatchObject({ crewRole: 'producer', standing: 'member' });
  });

  it('“Crews near you” uses only the city on the profile; “Crews looking for you” matches roles and marks Remote', async () => {
    on();
    expect(placeParts('Elizabeth, New Jersey')).toEqual(placeParts('elizabeth, NJ'));
    // Maya is in Newark, NJ: the Elizabeth crew is in her state; the Remote post house never counts as near.
    expect((await listCrews(maya(), 'near')).map((c) => c.slug)).toEqual(['union-avenue-crew']);
    const forMe = await crewsLookingFor(maya());
    expect(forMe.map((c) => [c.slug, c.matchedRoles, c.remote])).toEqual([['union-avenue-crew', ['cinematographer'], false]]);
    // Rosa edits and colors, in Queens: the Elizabeth crew wants an editor from anywhere (Remote OK), so it reaches her;
    // she's already in the other two crews, so they're left out.
    const rosa = await crewsLookingFor(buildViewer('m-rosa'));
    expect(rosa.map((c) => [c.slug, c.matchedRoles, c.remote])).toEqual([['union-avenue-crew', ['editor'], true]]);
  });

  it('saves, edits open roles with Remote OK, and archives', async () => {
    on();
    expect(await saveCrew(maya(), 'crew-kings-county', true)).toEqual({ ok: true, value: true });
    expect((await listCrews(maya(), 'saved')).map((c) => c.slug)).toEqual(['kings-county-shorts']);
    expect(await editCrew(maya(), 'crew-kings-county', { tagline: 'x' })).toEqual({ ok: false, errors: ['Only the Producer or a Co-lead can do that.'] });
    expect(await editCrew(admin(), 'crew-kings-county', { openRoles: [{ crewRole: 'colorist', remoteOk: true }], workMode: 'remote', homeBase: '' })).toEqual({ ok: true, value: true });
    expect((await listCrews(maya())).find((c) => c.slug === 'kings-county-shorts')).toMatchObject({ openRoles: ['colorist'], remoteRoles: ['colorist'], workMode: 'remote' });
    expect(await decideCrew(admin(), 'crew-kings-county', 'archived')).toEqual({ ok: true, value: true });
    expect((await listCrews(maya())).some((c) => c.slug === 'kings-county-shorts')).toBe(false);
    expect((await listCrews(admin(), 'archived')).map((c) => c.slug)).toEqual(['kings-county-shorts']);
  });
});
