import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createSampleApi, SAMPLE_CODE } from '@/core/api/sample';
import { plainText, roleLine, timeAgo } from '@/core/format';
import { appOpenFor, tabsFor } from '@/core/switches';
import type { Viewer } from '@/core/types';
import { useApp } from '@/state/store';

const member = async () => (await createSampleApi({ signedIn: true }).viewer())!;

describe('switches', () => {
  it('a module the website turned off has no tab; one it doesn’t list keeps it', () => {
    expect(tabsFor({ messages: false }).map((t) => t.id)).toEqual(['home', 'rooms', 'members', 'you']);
    expect(tabsFor({})).toHaveLength(5);
  });
  it('the app itself starts off: only Super Admins get in until its switch is on', async () => {
    const v: Viewer = await member();
    expect(appOpenFor({}, v)).toBe(false);
    expect(appOpenFor({ native_app: false }, v)).toBe(false);
    expect(appOpenFor({}, { ...v, isSuperAdmin: true })).toBe(true);
    expect(appOpenFor({ native_app: true }, v)).toBe(true);
  });
});
describe('words', () => {
  it('shortens the role on cards', () => { expect(roleLine({ role: 'Cinematographer', location: 'Newark, NJ' })).toBe('DoP · Newark, NJ'); expect(roleLine({ role: '', location: 'Newark, NJ' })).toBe('Newark, NJ'); });
  it('takes the marks off a post and keeps its words', () => expect(plainText('**Big** news: [the film](https://a.example/x)\n- one\n> two')).toBe('Big news: the film\n• one\ntwo'));
  it('says how long ago', () => { const now = Date.parse('2026-12-27T12:00:00Z'); expect(['2026-12-27T11:59:50Z', '2026-12-27T11:18:00Z', '2026-12-27T03:00:00Z', '2026-12-24T03:00:00Z', 'nonsense'].map((t) => timeAgo(t, now))).toEqual(['now', '42m', '9h', '3d', '']); });
});
describe('what survives folding lives above the layout', () => {
  beforeEach(() => useApp.getState().clear());
  const s = () => useApp.getState();
  it('a choice from the list replaces, a choice inside goes deeper, back returns', () => {
    s().show('rooms', { kind: 'room', id: 'a' }); s().deeper('rooms', { kind: 'post', id: 'p' }); s().deeper('rooms', { kind: 'member', id: 'm' });
    expect(s().open.rooms).toHaveLength(3);
    s().deeper('rooms', { kind: 'post', id: 'p' }); // somewhere already open: go back to it, don't pile up
    expect(s().open.rooms!.map((i) => i.kind)).toEqual(['room', 'post']);
    s().back('rooms'); s().back('rooms'); s().back('rooms');
    expect(s().open.rooms).toEqual([]);
    s().show('rooms', { kind: 'room', id: 'b' }); expect(s().open.rooms).toEqual([{ kind: 'room', id: 'b' }]);
  });
  it('signing out leaves nothing half-typed for the next person', () => { s().setDraft('post', 'private'); s().show('you', { kind: 'me' }); s().clear(); expect(s().drafts).toEqual({}); expect(s().open).toEqual({}); });
});
describe('sample members', () => {
  it('works end to end without a service', async () => {
    const api = createSampleApi();
    expect(await api.viewer()).toBeNull();
    expect((await api.startCode('nope')).ok).toBe(false);
    expect((await api.verifyCode('a@b.co', '000000')).ok).toBe(false);
    expect((await api.verifyCode('a@b.co', SAMPLE_CODE)).ok).toBe(true);
    expect((await api.viewer())!.member.name).toBe('Maya Okafor');
    const [post] = await api.feed();
    const loved = await api.react(post!.id, 'applause'); expect(loved.ok && loved.value.counts.applause).toBe(post!.counts.applause + 1);
    const undone = await api.react(post!.id, 'applause'); expect(undone.ok && undone.value.mine).toEqual(post!.mine);
    await api.comment(post!.id, ' Yes. '); expect((await api.feed())[0]!.comments.at(-1)!.body).toBe('Yes.');
    await api.publish('Hello', 'writers-room'); expect((await api.feed('writers-room'))[0]!.body).toBe('Hello');
    await api.send('amara-lin', 'Hi'); expect((await api.conversations())[0]!.lastBody).toBe('Hi');
    await api.setJoined('sound-music', true); expect((await api.rooms()).find((r) => r.id === 'sound-music')!.joined).toBe(true);
    expect((await api.members('editor queens')).map((m) => m.name)).toEqual(['Rosa Delgado']);
  });
});
describe('kept in step with the website', () => {
  it('roles, colors, icons and sample people match community-app (run `npm run sync` if this fails)', async () => {
    const sync = await import('../scripts/sync-from-community.mjs' as string) as { build: () => Promise<string>; buildSample: () => { text: string } };
    const file = (p: string) => readFileSync(new URL(`../src/generated/${p}`, import.meta.url), 'utf8');
    expect(await sync.build()).toBe(file('community.ts'));
    expect(sync.buildSample().text).toBe(file('sample.ts'));
  });
});
describe('colors', () => {
  const theme = readFileSync(new URL('../src/ui/theme.ts', import.meta.url), 'utf8');
  const looks = [...theme.matchAll(/ink: '[\s\S]*?\n\};/g)].map((m) => Object.fromEntries([...m[0].matchAll(/(\w+): '(#[0-9a-f]{6})'/g)].map((x) => [x[1]!, x[2]!])));
  const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
  it('words are at least 4.5 to 1 on every ground, light and dark', () => {
    expect(looks).toHaveLength(2);
    for (const c of looks) {
      for (const ground of ['ink', 'surface', 'surface2']) for (const word of ['text', 'muted', 'gold', 'danger']) expect(contrast(c[word]!, c[ground]!), `${word} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.muted!, c.field!)).toBeGreaterThanOrEqual(4.5); expect(contrast(c.onGold!, c.gold!)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
describe('no phone names or fixed phone sizes decide anything', () => {
  it('the app’s code never asks which phone it is on', async () => {
    const { globSync } = await import('node:fs');
    const files = globSync('src/**/*.{ts,tsx}', { cwd: new URL('..', import.meta.url) }).filter((f) => !/preview|generated/.test(f));
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) expect(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), f).not.toMatch(/expo-device|isPad|modelName|deviceName|Dimensions\.get/);
  });
});
