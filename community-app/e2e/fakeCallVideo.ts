import type { Page } from '@playwright/test';

/**
 * A live call's pictures without a video service: the browser gets this stand-in for RealtimeRoom instead of the real one,
 * so the call window can be looked at with (made-up) people in it. Pictures are drawn in the page from the preview's own
 * sample photos. This checks the layout only; it says nothing about real sound or video between two people.
 */
export interface FakePerson { id: string; name: string; photo: string; tall?: boolean }
export async function fakeCallVideo(page: Page, people: FakePerson[], mine: Omit<FakePerson, 'id' | 'name'>) {
  await page.route(/\/src\/core\/messenger\/index\.ts/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()).replace(/callMediaReady = api\.callMediaReady/, 'callMediaReady = true') });
  });
  await page.route(/\/src\/core\/live\/realtimeRoom\.ts/, (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
const people = ${JSON.stringify(people)}; const mine = ${JSON.stringify(mine)};
async function picture({ photo, tall }) {
  const c = document.createElement('canvas'); c.width = tall ? 720 : 1280; c.height = tall ? 1280 : 720;
  const img = new Image(); img.src = '/src/assets/demo/' + photo + '.webp'; await img.decode();
  const k = Math.max(c.width / img.width, c.height / img.height); const w = img.width * k; const h = img.height * k;
  const draw = () => c.getContext('2d').drawImage(img, (c.width - w) / 2, (c.height - h) * 0.25, w, h);
  draw(); setInterval(draw, 200);
  return c.captureStream(5);
}
export const gathered = () => Promise.resolve();
export class RealtimeRoom {
  constructor(id, deps, events) { this.events = events; this.local = null; this.gone = false; }
  async join() { const all = await Promise.all(people.map(async (p) => [p.id, await picture(p)])); if (!this.gone) this.events.onPeers(new Map(all), new Map(people.map((p) => [p.id, p.name]))); }
  async setCamera() {}
  async share() { this.local ??= await picture(mine); }
  setMicrophone() {} tell() {} localStream() { return this.local; } receivedStreams() { return people.length; }
  async leave() { this.gone = true; this.events.onPeers(new Map(), new Map()); }
}`,
  }));
}
