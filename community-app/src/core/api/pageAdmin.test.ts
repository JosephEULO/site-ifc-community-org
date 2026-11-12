/** The Admin tab's data rules (Joey, 2026-11-12): About text and the picture switch on Spaces, Events and Projects. */
import { describe, expect, it } from 'vitest';
import { adminStore } from './adminStore';
import { eventStore } from './eventStore';
import { projectStore } from './projectStore';
import { buildViewer, canEditPage, getMemberById, getSpace, setMemberShowAvatar, setPageAbout, setPageShowAvatar, updateSpaceSettings } from './mockApi';
import { LOUNGE_SPACE_ID } from './seed';

const crew = { kind: 'space', id: 'space-crew' } as const;
const ABOUT = 'Crew Call is where productions find **gaffers, grips** and sound people this weekend.';
const lastLog = () => adminStore.audit().at(-1);

/** Maya moderates Crew Call without being a community moderator. */
function makeMayaASpaceModerator(spaceId = 'space-crew') {
  adminStore.setSpaceSettings(spaceId, { moderatorIds: ['m-maya'] });
}

describe('Space About', () => {
  it('a Space’s own moderator, a community moderator and a Super Admin edit it, each change logged', async () => {
    makeMayaASpaceModerator();
    for (const id of ['m-maya', 'm-sam', 'm-joseph']) {
      const text = `${ABOUT} Edited by ${id}.`;
      const result = await setPageAbout(buildViewer(id), crew, text);
      expect(result).toEqual({ ok: true, value: text });
      expect(lastLog()).toMatchObject({ actorId: id, area: 'space', summary: 'Edited About for Crew Call' });
    }
    expect((await getSpace(buildViewer('m-amara'), 'crew-call'))!.space.description).toBe(`${ABOUT} Edited by m-joseph.`);
  });

  it('a member can’t, and the forged viewer they pass in changes nothing', async () => {
    const before = adminStore.audit().length;
    const amara = buildViewer('m-amara');
    expect(canEditPage(amara, crew)).toBe(false);
    const forged = { ...amara, member: { ...amara.member!, platformRole: 'super_admin' as const } };
    expect((await setPageAbout(forged, crew, ABOUT)).ok).toBe(false);
    expect(adminStore.audit()).toHaveLength(before);
  });

  it('keeps the description limits and cleans the text', async () => {
    expect(await setPageAbout(buildViewer('m-sam'), crew, 'Too short')).toEqual({ ok: false, errors: ['Descriptions need 10 to 600 characters.'] });
    expect((await setPageAbout(buildViewer('m-sam'), crew, 'x'.repeat(601))).ok).toBe(false);
  });

  it('works in the Lounge too', async () => {
    makeMayaASpaceModerator(LOUNGE_SPACE_ID);
    expect((await setPageAbout(buildViewer('m-maya'), { kind: 'space', id: LOUNGE_SPACE_ID }, 'Everyone starts here: say hello and meet the Collective.')).ok).toBe(true);
  });

  it('a Space’s moderator still can’t rename it or change who can join', async () => {
    makeMayaASpaceModerator();
    expect((await updateSpaceSettings(buildViewer('m-maya'), 'space-crew', { name: 'Renamed' })).ok).toBe(false);
    expect((await updateSpaceSettings(buildViewer('m-maya'), 'space-crew', { visibility: 'private' })).ok).toBe(false);
  });
});

describe('the Space picture over the banner', () => {
  it('is on by default; the same people turn it off and on, logged; a member can’t', async () => {
    expect((await getSpace(buildViewer('m-amara'), 'crew-call'))!.space.showAvatar).not.toBe(false);
    makeMayaASpaceModerator();
    expect(await setPageShowAvatar(buildViewer('m-maya'), crew, false)).toEqual({ ok: true, value: false });
    expect(lastLog()).toMatchObject({ area: 'space', summary: 'Turned off the Space picture on the banner of Crew Call' });
    expect((await getSpace(buildViewer('m-amara'), 'crew-call'))!.space.showAvatar).toBe(false);
    expect((await setPageShowAvatar(buildViewer('m-amara'), crew, true)).ok).toBe(false);
    expect((await setPageShowAvatar(buildViewer('m-sam'), crew, true)).ok).toBe(true);
    expect(lastLog()).toMatchObject({ summary: 'Turned on the Space picture on the banner of Crew Call' });
  });
});

describe('events', () => {
  it('its creator, its Space’s moderator, community moderators and Super Admins edit About and the switch; a member can’t', async () => {
    eventStore.upsert({ ...eventStore.byId('e3')!, createdBy: 'm-rosa' });
    makeMayaASpaceModerator();
    const event = { kind: 'event', id: 'e3' } as const;
    for (const id of ['m-rosa', 'm-maya', 'm-sam', 'm-joseph']) {
      expect((await setPageAbout(buildViewer(id), event, `Bring your reel on your phone. (${id})`)).ok).toBe(true);
      expect(lastLog()).toMatchObject({ area: 'event', summary: 'Edited About for Collective Mixer: Jersey City' });
    }
    expect((await setPageShowAvatar(buildViewer('m-rosa'), event, false)).ok).toBe(true);
    expect(eventStore.byId('e3')!.showAvatar).toBe(false);
    expect(lastLog()).toMatchObject({ summary: 'Turned off the picture on the banner of Collective Mixer: Jersey City' });
    expect((await setPageAbout(buildViewer('m-amara'), event, 'Hijacked')).ok).toBe(false);
    expect((await setPageShowAvatar(buildViewer('m-amara'), event, true)).ok).toBe(false);
    expect(eventStore.byId('e3')!.description).toBe('Bring your reel on your phone. (m-joseph)');
  });
});

describe('projects and challenges', () => {
  it('community moderators and Super Admins edit About; members can’t; there is no picture switch', async () => {
    const project = { kind: 'project', id: 'pr2' } as const;
    expect((await setPageAbout(buildViewer('m-maya'), project, 'Owner, but not a moderator.')).ok).toBe(false);
    expect((await setPageAbout(buildViewer('m-sam'), project, 'We shoot over two nights in January.')).ok).toBe(true);
    expect(projectStore.byId('pr2')!.description).toBe('We shoot over two nights in January.');
    expect(lastLog()).toMatchObject({ area: 'project', summary: 'Edited About for Graveyard Shift' });
    expect((await setPageAbout(buildViewer('m-joseph'), project, 'x'.repeat(2001))).ok).toBe(false);
    expect((await setPageShowAvatar(buildViewer('m-joseph'), project, false)).ok).toBe(false);
  });
});

describe('profiles', () => {
  it('the owner, moderators and Super Admins switch the profile picture over the banner; other members can’t', async () => {
    for (const [id, on] of [['m-maya', false], ['m-sam', true], ['m-joseph', false]] as const) {
      expect(await setMemberShowAvatar(buildViewer(id), 'm-maya', on)).toEqual({ ok: true, value: on });
      expect(lastLog()).toMatchObject({ actorId: id, area: 'member', summary: `Turned ${on ? 'on' : 'off'} the profile picture on the banner of Maya Okafor` });
    }
    expect(getMemberById('m-maya')!.showAvatar).toBe(false);
    expect((await setMemberShowAvatar(buildViewer('m-rosa'), 'm-maya', true)).ok).toBe(false);
    expect(getMemberById('m-maya')!.showAvatar).toBe(false);
  });
});
