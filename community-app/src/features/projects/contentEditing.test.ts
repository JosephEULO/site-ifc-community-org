import { describe, expect, it } from 'vitest';
import { buildViewer, createEvent, createProject, getAuditLog, getEvents, getProjects, setProjectPicture, updateEvent, updateProject } from '@/core/api/mockApi';

const admin = () => buildViewer('m-joseph');
const sam = () => buildViewer('m-sam'); // community moderator
const maya = () => buildViewer('m-maya'); // member
const event = { title: 'Lighting on a Budget', kind: 'Workshop' as const, startsAt: '2026-12-10T23:00:00.000Z', location: 'Elizabeth, NJ', summary: 'Practical lighting with gear you already own.' };
const project = { title: 'Night Bus', kind: 'Project' as const, stage: 'Development', summary: 'A short set on the last bus out of Newark.', lookingFor: 'Actors, Gaffer', deadline: '2027-01-15', status: 'open' as const };

describe('moderators and the super-admin manage Events, Projects and Challenges (Joey, 2026-11-12)', () => {
  it('moderators create and edit events; members cannot', async () => {
    expect((await createEvent(maya(), event)).ok).toBe(false);
    const made = await createEvent(sam(), event);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    // A moderator can edit an event someone else made, including its date and status.
    const seeded = (await getEvents()).find((e) => e.createdBy !== 'm-sam' && e.id !== made.value.id)!;
    const changed = await updateEvent(sam(), seeded.id, { ...seeded, startsAt: '2026-12-20T23:00:00.000Z', status: 'postponed' });
    expect(changed.ok).toBe(true);
    expect((await getEvents()).find((e) => e.id === seeded.id)).toMatchObject({ status: 'postponed', startsAt: '2026-12-20T23:00:00.000Z' });
    expect((await updateEvent(maya(), seeded.id, { ...seeded, title: 'Hijacked' })).ok).toBe(false);
    const log = (await getAuditLog(admin()))!.filter((r) => r.area === 'event');
    expect(log[0]).toMatchObject({ summary: `Edited the event ${seeded.title}` });
    expect(log[0]!.detail).toContain('date and time');
    expect(log[0]!.detail).toContain('Now: Postponed');
  });

  it('moderators create and edit projects and challenges, and change their pictures', async () => {
    expect((await createProject(maya(), project)).ok).toBe(false);
    const made = await createProject(sam(), project);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.value).toMatchObject({ ownerId: 'm-sam', lookingFor: ['Actors', 'Gaffer'], deadline: '2027-01-15' });
    expect((await getProjects()).some((p) => p.id === made.value.id)).toBe(true);
    const edited = await updateProject(admin(), 'pr2', { title: 'Graveyard Shift', kind: 'Project', stage: 'Post-production', summary: 'A short about night-shift nurses and the hours nobody sees.', lookingFor: 'Colorist', deadline: '', status: 'closed' });
    expect(edited.ok).toBe(true);
    expect((await getProjects()).find((p) => p.id === 'pr2')).toMatchObject({ stage: 'Post-production', status: 'closed', ownerId: 'm-maya' });
    expect((await updateProject(maya(), 'pr2', { ...project })).ok).toBe(false);
    expect((await updateProject(sam(), 'pr1', { ...project, title: 'x' })).ok).toBe(false);
    expect((await setProjectPicture(sam(), 'pr3', { src: 'data:image/webp;base64,AAAA', focusX: 50, focusY: 50, zoom: 1 })).ok).toBe(true);
    expect((await setProjectPicture(maya(), 'pr3', null)).ok).toBe(false);
    const log = (await getAuditLog(admin()))!.filter((r) => r.area === 'project').map((r) => r.summary);
    expect(log).toEqual(expect.arrayContaining(['Created the project Night Bus', 'Edited the project Graveyard Shift', 'Changed the picture of Shore Shorts']));
  });
});
