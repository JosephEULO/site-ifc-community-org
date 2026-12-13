import { describe, expect, it } from 'vitest';
import { buildViewer } from '@/core/api/mockApi';
import { communityStore } from '@/core/api/communityStore';
import { projectStore } from '@/core/api/projectStore';
import { useSettingsStore } from '@/core/settings/settingsStore';
import * as c from './mockCollab';
import type { NewFilm } from './types';
import { formatTimecode, parseTimecode } from './types';

const as = (id: string | null) => buildViewer(id);
const REEL = 'https://vimeo.com/123456789';
const privacy = (id: string, who: 'everyone' | 'shared' | 'nobody') =>
  useSettingsStore.getState().update(id, (s) => ({ ...s, privacy: { ...s.privacy, whoCanMessage: who } }));

describe('direct messages', () => {
  it('sends, notifies once per unread stretch, and clears on reading', async () => {
    await c.markConversationRead(as('m-maya'), 'conv-theo-maya');
    expect(await c.unreadMessageCount(as('m-maya'))).toBe(0);
    expect((await c.sendMessage(as('m-theo'), 'm-maya', 'One more thing: bring the sides.')).ok).toBe(true);
    expect((await c.sendMessage(as('m-theo'), 'm-maya', 'And a water bottle.')).ok).toBe(true);
    expect(await c.unreadMessageCount(as('m-maya'))).toBe(2);
    expect(communityStore.notifications('m-maya').filter((n) => n.kind === 'message')).toHaveLength(1);
    await c.markConversationRead(as('m-maya'), 'conv-theo-maya');
    expect(await c.unreadMessageCount(as('m-maya'))).toBe(0);
  });

  it('respects “Who can message me”, but a reply is always allowed to someone who wrote first', async () => {
    privacy('m-june', 'nobody');
    const blocked = await c.sendMessage(as('m-maya'), 'm-june', 'Hi June');
    expect(blocked.ok).toBe(false);
    privacy('m-maya', 'nobody');
    expect(await c.canMessage(as('m-theo'), 'm-maya')).toBe(true); // Maya wrote to Theo first
  });

  it('blocking stops messages both ways and hides the conversation', async () => {
    expect((await c.setBlocked(as('m-maya'), 'm-theo', true)).ok).toBe(true);
    expect((await c.sendMessage(as('m-theo'), 'm-maya', 'Hello?')).ok).toBe(false);
    expect((await c.sendMessage(as('m-maya'), 'm-theo', 'Hello?')).ok).toBe(false);
    expect(await c.listConversations(as('m-maya'))).toEqual([]);
    expect((await c.blockedMembers(as('m-maya'))).map((m) => m.id)).toEqual(['m-theo']);
  });

  it('visitors and messages to yourself are refused', async () => {
    expect((await c.sendMessage(as(null), 'm-maya', 'hi')).ok).toBe(false);
    expect((await c.sendMessage(as('m-maya'), 'm-maya', 'hi')).ok).toBe(false);
  });
});

describe('the Lounge and chat reports', () => {
  it('members post, a reporter flags a message, and a moderator hides it from the queue', async () => {
    const posted = await c.postLounge(as('m-maya'), 'Anyone have a C-stand to lend?');
    expect(posted.ok).toBe(true);
    expect((await c.reportMessage(as('m-theo'), { loungeMessageId: 'lg-2', reason: 'spam' })).ok).toBe(true);
    expect(await c.chatReportQueue(as('m-maya'))).toEqual([]); // members don't see the queue
    const queue = await c.chatReportQueue(as('m-sam'));
    expect(queue).toHaveLength(1);
    expect(queue[0]!.body).toContain('Night exteriors');
    const resolved = await c.resolveChatReport(as('m-sam'), queue[0]!, 'hide');
    expect(resolved).toEqual({ ok: true, value: 1 });
    expect((await c.listLounge(as('m-maya'))).some((m) => m.id === 'lg-2')).toBe(false);
    expect((await c.listLounge(as('m-sam'))).find((m) => m.id === 'lg-2')?.hidden).toBe(true);
  });

  it('caps the Lounge at 10 messages a minute per member', async () => {
    for (let i = 0; i < 10; i++) expect((await c.postLounge(as('m-theo'), `line ${i}`)).ok).toBe(true);
    const eleventh = await c.postLounge(as('m-theo'), 'one too many');
    expect(eleventh.ok).toBe(false);
  });
});

describe('joining projects', () => {
  it('a Storyteller asks to join, the owner adds them, and they can leave', async () => {
    const project = projectStore.all().find((p) => p.kind === 'Project')!;
    expect((await c.requestToJoin(as('m-theo'), project.id, 'Sound', 'I have a kit.')).ok).toBe(false); // Community tier
    const asked = await c.requestToJoin(as('m-sam'), project.id, 'Sound mixer', 'Happy to record on set.');
    expect(asked.ok).toBe(true);
    const ownerView = await c.getProjectDetail(as(project.ownerId), project.id);
    expect(ownerView.requests.map((r) => r.requester.id)).toContain('m-sam');
    expect((await c.answerJoinRequest(as(project.ownerId), ownerView.requests.find((r) => r.requester.id === 'm-sam')!.id, true)).ok).toBe(true);
    expect((await c.getProjectDetail(as('m-sam'), project.id)).isOnTeam).toBe(true);
    expect((await c.leaveProject(as('m-sam'), project.id, 'm-sam')).ok).toBe(true);
    expect((await c.getProjectDetail(as('m-sam'), project.id)).isOnTeam).toBe(false);
  });
});

describe('casting calls and jobs', () => {
  it('a Filmmaker posts a call; only Talent and up apply, with a reel; the poster answers', async () => {
    const base = { title: 'Short drama', roleName: 'Ines, 40s', description: 'A mother waiting for a call.', paid: true, pay: '', shootDates: 'Jan', location: 'Newark', remote: false, applyBy: null };
    expect((await c.saveCastingCall(as('m-maya'), null, { ...base, pay: '$200' })).ok).toBe(false); // Talent can't post
    expect((await c.saveCastingCall(as('m-rosa'), null, base)).ok).toBe(false); // paid needs the pay
    const call = await c.saveCastingCall(as('m-rosa'), null, { ...base, pay: '$200 a day' });
    expect(call.ok).toBe(true);
    const id = call.ok ? call.value : '';
    expect((await c.apply(as('m-theo'), { castingCallId: id, message: 'I would love to read for Ines.', link: REEL })).ok).toBe(false); // Community tier
    expect((await c.apply(as('m-maya'), { castingCallId: id, message: 'I would love to read for Ines.', link: 'https://example.com/me' })).ok).toBe(false); // reel must be YouTube or Vimeo
    const applied = await c.apply(as('m-maya'), { castingCallId: id, message: 'I would love to read for Ines.', link: REEL });
    expect(applied.ok).toBe(true);
    expect(await c.listApplications(as('m-theo'), { castingCallId: id })).toEqual([]); // strangers see nothing
    const mine = await c.listApplications(as('m-rosa'), { castingCallId: id });
    expect(mine).toHaveLength(1);
    expect((await c.setApplicationStatus(as('m-rosa'), mine[0]!.id, 'shortlisted')).ok).toBe(true);
    expect(communityStore.notifications('m-maya').some((n) => n.kind === 'application_update')).toBe(true);
  });

  it('every job lists its pay, and any member can apply', async () => {
    const base = { title: 'Boom op', kind: 'gig' as const, department: 'Sound', rate: '', dates: 'Feb 2', location: 'Newark', remote: false, description: 'One day on set in Newark.', applyBy: null };
    expect((await c.saveJob(as('m-rosa'), null, base)).ok).toBe(false);
    expect((await c.saveJob(as('m-rosa'), null, { ...base, rate: 'unpaid' })).ok).toBe(false);
    const job = await c.saveJob(as('m-rosa'), null, { ...base, rate: '$300 a day' });
    expect(job.ok).toBe(true);
    const applied = await c.apply(as('m-theo'), { jobId: job.ok ? job.value : '', message: 'I own a Sound Devices kit and boom.', link: '' });
    expect(applied.ok).toBe(true);
  });
});

describe('Rough Cuts and the Screening room', () => {
  it('shows the four finished films, credited and playable, to members (Joey, 2026-11-14)', async () => {
    const films = await c.listFilms(as('m-maya'), 'screening');
    for (const title of ['Sintel', 'Tears of Steel', 'Cosmos Laundromat', 'Spring']) {
      const f = films.find((x) => x.title === title);
      expect(f?.status).toBe('listed');
      expect(f?.videoUrl).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=/);
      expect(f?.credits).toMatch(/Directed by .+ licensed CC BY .+ Sample entry/);
    }
  });

  const film = (over: Partial<NewFilm> = {}): NewFilm => ({ kind: 'rough_cut', title: 'Tide', logline: 'A fisherman’s last season on the bay.', videoUrl: REEL, runtimeMinutes: 12, credits: '', feedbackWanted: 'Pacing', audience: 'members', challengeId: null, consentRights: true, consentPeople: true, ...over });

  it('rough cuts need the Filmmaker tier and both consents, and list at once', async () => {
    expect((await c.submitFilm(as('m-maya'), film())).ok).toBe(false);
    expect((await c.submitFilm(as('m-rosa'), film({ consentPeople: false }))).ok).toBe(false);
    expect((await c.submitFilm(as('m-rosa'), film({ videoUrl: 'https://example.com/film.mp4' }))).ok).toBe(false);
    const shared = await c.submitFilm(as('m-rosa'), film());
    expect(shared.ok).toBe(true);
    expect((await c.getFilm(as('m-theo'), shared.ok ? shared.value : ''))?.status).toBe('listed');
  });

  it('a rough cut for the team only is hidden from other members', async () => {
    const shared = await c.submitFilm(as('m-rosa'), film({ audience: 'team' }));
    const id = shared.ok ? shared.value : '';
    expect(await c.getFilm(as('m-theo'), id)).toBeNull();
    expect(await c.getFilm(as('m-sam'), id)).not.toBeNull(); // moderators
  });

  it('Screening room films wait for a moderator, then members vote (not for their own)', async () => {
    const sent = await c.submitFilm(as('m-theo'), film({ kind: 'screening', title: 'Commute' }));
    const id = sent.ok ? sent.value : '';
    expect((await c.getFilm(as('m-maya'), id))).toBeNull();
    expect((await c.listFilms(as('m-sam'), 'screening')).some((f) => f.id === id)).toBe(true);
    expect((await c.reviewFilm(as('m-maya'), id, 'listed', '')).ok).toBe(false);
    expect((await c.reviewFilm(as('m-sam'), id, 'listed', 'Lovely.')).ok).toBe(true);
    expect((await c.voteForFilm(as('m-theo'), id, true)).ok).toBe(false);
    expect(await c.voteForFilm(as('m-maya'), id, true)).toEqual({ ok: true, value: 1 });
    expect(communityStore.notifications('m-theo').some((n) => n.kind === 'film_review')).toBe(true);
  });

  it('only the Super Admin gives awards; feedback can carry a time code', async () => {
    expect((await c.giveAward(as('m-sam'), 'film-ferry', 'Best Short')).ok).toBe(false);
    expect((await c.giveAward(as('m-joseph'), 'film-ferry', 'Best Short')).ok).toBe(true);
    const fb = await c.addFeedback(as('m-maya'), 'film-rough', 'The cut at the stall works.', parseTimecode('4:05'));
    expect(fb.ok).toBe(true);
    expect((await c.listFeedback(as('m-rosa'), 'film-rough')).at(-1)?.atSeconds).toBe(245);
  });

  it('formats and reads time codes', () => {
    expect(formatTimecode(245)).toBe('4:05');
    expect(formatTimecode(3725)).toBe('1:02:05');
    expect(parseTimecode('1:02:05')).toBe(3725);
    expect(parseTimecode('soon')).toBeNull();
  });
});

describe('Rough Cuts Insight (Joey, 2026-11-14)', () => {

  it('part 2: counts each person who opens a version once, never the owner, and tells only the owner how many', async () => {
    const before = (await c.insightViewCounts(as('m-joseph'), 'film-tollbooth'))!;
    expect(before['ver-tollbooth-1']).toBe(9);
    await c.markInsightViewed(as('m-joseph'), 'film-tollbooth', 'ver-tollbooth-1'); // the owner
    await c.markInsightViewed(as('m-maya'), 'film-tollbooth', 'ver-tollbooth-1'); // already counted
    await c.markInsightViewed(as('m-rosa'), 'film-tollbooth', 'ver-nope'); // not this film's
    expect((await c.insightViewCounts(as('m-joseph'), 'film-tollbooth'))!['ver-tollbooth-1']).toBe(9);
    expect(await c.insightViewCounts(as('m-maya'), 'film-tollbooth')).toBeNull();
    expect(await c.insightViewCounts(as('m-sam'), 'film-tollbooth')).toBeNull();
  });
  const insightFilm = (extra: Partial<Parameters<typeof c.submitInsightFilm>[1]> = {}) => ({
    title: 'Tráfico (rough cut)', logline: 'A toll collector sees one car too many.', videoUrl: 'https://vimeo.com/123456789', runtimeMinutes: 12, credits: '',
    audience: 'members' as const, consentRights: true, consentPeople: true, genre: 'Thriller', format: 'Short', stage: 'Rough cut', director: 'Rosa Delgado',
    statement: '', versionLabel: 'V1', opensAt: null, closesAt: null,
    categories: [{ key: 'pacing', rating: true }, { key: 'dialogue', rating: false }, { key: 'custom-ending', label: 'The ending', custom: true, rating: false }],
    questions: [{ categoryKey: 'pacing', text: 'Where did your attention drift?' }],
    ...extra,
  });
  const share = async () => {
    const r = await c.submitInsightFilm(as('m-rosa'), insightFilm());
    if (!r.ok) throw new Error(r.errors.join(', '));
    return r.value;
  };
  const note = (who: string, filmId: string, extra: Partial<Parameters<typeof c.saveInsightNote>[2]> = {}) =>
    c.saveInsightNote(as(who), filmId, { categoryKey: 'pacing', sentiment: 'concern', rating: null, questionId: null, body: `${who}: the middle drags`, atSeconds: 300, ...extra });

  it('a filmmaker shares a cut with chosen categories; viewers get only those categories', async () => {
    const id = await share();
    const info = await c.getInsightFilm(as('m-maya'), id);
    expect(info?.config.categories.map((x) => x.label)).toEqual(['Pacing & Rhythm', 'Dialogue', 'The ending']);
    expect(info?.versions.map((v) => [v.label, v.runtimeSeconds])).toEqual([['V1', 720]]);
    expect(info?.isOwner).toBe(false);
    expect((await c.submitInsightFilm(as('m-maya'), insightFilm())).ok).toBe(false); // Filmmaker tier
    expect((await note('m-maya', id, { categoryKey: 'cinematography' })).ok).toBe(false);
  });

  it('each viewer reads only their own notes; the filmmaker and the Super Admin read all; another filmmaker reads none', async () => {
    const id = await share();
    const maya = await note('m-maya', id);
    expect(maya.ok).toBe(true);
    expect((await note('m-theo', id, { categoryKey: 'dialogue', sentiment: 'positive', body: 'Theo: sharp lines', atSeconds: 95 })).ok).toBe(true);
    expect((await c.listInsightNotes(as('m-maya'), id)).map((n) => n.body)).toEqual(['m-maya: the middle drags']);
    expect((await c.listInsightNotes(as('m-theo'), id)).map((n) => n.body)).toEqual(['Theo: sharp lines']);
    expect((await c.listInsightNotes(as('m-rosa'), id)).map((n) => n.body).sort()).toEqual(['Theo: sharp lines', 'm-maya: the middle drags']);
    // The Super Admin (m-joseph in the preview) reads every note, read only (the owner, Dec 13, 2026).
    expect((await c.listInsightNotes(as('m-joseph'), id)).map((n) => n.body).sort()).toEqual(['Theo: sharp lines', 'm-maya: the middle drags']);
    expect(await c.insightViewCounts(as('m-joseph'), id)).not.toBeNull();
    expect(await c.insightViewCounts(as('m-theo'), id)).toBeNull();
    expect(await c.listInsightNotes(as('m-sam'), id)).toEqual([]);
    // Theo can't change or delete Maya's note; moderators look only through the logged review.
    const mayaId = maya.ok ? maya.value : '';
    expect((await note('m-theo', id, { id: mayaId, body: 'changed by Theo' })).ok).toBe(false);
    expect((await c.deleteInsightNote(as('m-theo'), mayaId)).ok).toBe(false);
    const review = await c.moderateInsightNotes(as('m-sam'), id);
    expect(review.ok && review.value.length).toBe(2);
    expect((await c.moderateInsightNotes(as('m-maya'), id)).ok).toBe(false);
  });

  it('checks ratings, time codes, the window and the filmmaker’s own notes', async () => {
    const id = await share();
    expect((await note('m-maya', id, { categoryKey: 'dialogue', rating: 4 })).ok).toBe(false);
    expect((await note('m-maya', id, { rating: 6 })).ok).toBe(false);
    expect((await note('m-maya', id, { atSeconds: 900 })).ok).toBe(false);
    expect((await note('m-rosa', id)).ok).toBe(false);
    const later = await c.submitInsightFilm(as('m-rosa'), insightFilm({ title: 'Blink (rough cut)', opensAt: new Date(Date.now() + 86_400_000).toISOString() }));
    expect(later.ok && (await note('m-maya', later.value)).ok).toBe(false);
    expect((await c.addFeedback(as('m-maya'), id, 'A public note here', null)).ok).toBe(false);
  });

  it('keeps each note with the version and question set it answered', async () => {
    const id = await share();
    await note('m-maya', id, { categoryKey: 'dialogue', sentiment: 'concern', body: 'On V1: stiff dialogue' });
    expect((await c.setInsightConfig(as('m-rosa'), id, [{ key: 'editing', rating: false }], [])).ok).toBe(true);
    expect((await c.addFilmVersion(as('m-rosa'), id, 'V2', 'https://vimeo.com/987654321', 11)).ok).toBe(true);
    expect((await c.addFilmVersion(as('m-maya'), id, 'V3', 'https://vimeo.com/987654321', 11)).ok).toBe(false);
    expect((await note('m-maya', id, { categoryKey: 'dialogue', body: 'still stiff' })).ok).toBe(false);
    await note('m-maya', id, { categoryKey: 'editing', sentiment: 'positive', body: 'On V2: tighter', atSeconds: 60 });
    const info = (await c.getInsightFilm(as('m-rosa'), id))!;
    const notes = await c.listInsightNotes(as('m-rosa'), id);
    const label = (versionId: string) => info.versions.find((v) => v.id === versionId)?.label;
    const revision = (configId: string) => info.configs.find((x) => x.id === configId)?.revision;
    expect(notes.map((n) => [n.body, label(n.versionId), revision(n.configId)]).sort()).toEqual([['On V1: stiff dialogue', 'V1', 1], ['On V2: tighter', 'V2', 2]]);
  });
});
