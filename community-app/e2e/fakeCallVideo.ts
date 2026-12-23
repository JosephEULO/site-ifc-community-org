import type { Page } from '@playwright/test';

/**
 * A live call's pictures without a video service: the browser gets this stand-in for RealtimeRoom instead of the real one,
 * so the call window can be looked at with (made-up) people in it. Pictures are drawn in the page from the preview's own
 * sample photos. This checks the layout only; it says nothing about real sound or video between two people.
 */
export interface FakePerson { id: string; name: string; photo: string; tall?: boolean }
/** `sharing`: whose screen is being shared from the start (MSG-005); window.fakeScreen('id' | null) changes it later. */
export async function fakeCallVideo(page: Page, people: FakePerson[], mine: Omit<FakePerson, 'id' | 'name'>, sharing: string | null = null) {
  await page.route(/\/src\/core\/messenger\/index\.ts/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()).replace(/callMediaReady = api\.callMediaReady/, 'callMediaReady = true') });
  });
  await page.route(/\/src\/core\/live\/realtimeRoom\.ts/, (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
const sharing = ${JSON.stringify(sharing)}; const people = ${JSON.stringify(people)}; const mine = ${JSON.stringify(mine)};
async function picture({ photo, tall }) {
  const c = document.createElement('canvas'); c.width = tall ? 720 : 1280; c.height = tall ? 1280 : 720;
  const img = new Image(); img.src = '/src/assets/demo/' + photo + '.webp'; await img.decode();
  const k = Math.max(c.width / img.width, c.height / img.height); const w = img.width * k; const h = img.height * k;
  const draw = () => c.getContext('2d').drawImage(img, (c.width - w) / 2, (c.height - h) * 0.25, w, h);
  draw(); setInterval(draw, 200);
  return c.captureStream(5);
}
function desk() {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const g = c.getContext('2d');
  const draw = () => {
    g.fillStyle = '#f7f5f0'; g.fillRect(0, 0, 1920, 1080); g.fillStyle = '#1d2733'; g.fillRect(0, 0, 1920, 90); g.fillStyle = '#fff'; g.font = '600 40px sans-serif'; g.fillText('The Last Ferry: shooting schedule', 40, 58);
    ['Day 1   Ferry terminal, dawn        Cast: Theo, June', 'Day 2   Diner interior              Cast: June, Rosa', 'Day 3   Rooftop, magic hour         Cast: Theo', 'Day 4   Pickups and wild sound      Crew only'].forEach((row, i) => { g.fillStyle = i % 2 ? '#ece7dc' : '#fff'; g.fillRect(40, 140 + i * 200, 1840, 180); g.fillStyle = '#1d2733'; g.font = '44px monospace'; g.fillText(row, 80, 245 + i * 200); });
    g.strokeStyle = '#d33'; g.lineWidth = 12; g.strokeRect(6, 6, 1908, 1068);
  };
  draw(); setInterval(draw, 200); return c.captureStream(5);
}
export const canShareScreen = () => !matchMedia('(pointer: coarse)').matches;
export const gathered = () => Promise.resolve();
export class MustAgree extends Error { constructor(message, recording) { super(message); this.recording = recording; } }
export class RealtimeRoom {
  constructor(id, deps, events) { this.events = events; this.local = null; this.gone = false; }
  refresh() { window.asked = (window.asked ?? 0) + 1; }
  myScreenStream() { return null; }
  async join() { window.fakeRecording = (news) => this.events.onRecording?.(news); if (window.recordedFor && !window.recordedFor.agreed) throw new MustAgree('', window.recordedFor); const all = await Promise.all(people.map(async (p) => [p.id, await picture(p)])); if (!this.gone) { this.events.onPeers(new Map(all), new Map(people.map((p) => [p.id, p.name]))); window.fakeScreen = (id) => this.theirs(id); if (sharing) this.theirs(sharing); } }
  theirs(id) { const p = people.find((x) => x.id === id); this.events.onScreen?.(p ? { id: 'share-' + id, profileId: id, name: p.name, mine: false, stream: desk() } : null); }
  async shareScreen() { this.events.onScreen?.({ id: 'mine', profileId: '', name: '', mine: true, stream: null }); return true; }
  async stopScreen() { this.events.onScreen?.(null); }
  async setCamera() {}
  async share() { this.local ??= await picture(mine); }
  setMicrophone() {} tell() {} localStream() { return this.local; } receivedStreams() { return people.length; }
  async leave() { this.gone = true; this.events.onPeers(new Map(), new Map()); }
}`,
  }));
}
