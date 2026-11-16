import { describe, expect, it, vi } from 'vitest';
import type { Member } from '../types';

describe('preview member store', () => {
  it('gives sample members their headshots even when an older copy without one is saved in the browser', async () => {
    const { members } = await import('./seed');
    const old: Member[] = members.map((m) => ({ ...m, bio: 'An old one-line bio.', avatar: { from: '#111', to: '#000', alt: 'Portrait placeholder' } }));
    old[0] = { ...old[0]!, avatar: { from: '#111', to: '#000', alt: 'Mine', src: 'data:image/png;base64,AAAA' } };
    localStorage.setItem('ifc-demo-members-v1', JSON.stringify(old));
    vi.resetModules();
    const { store } = await import('./store');
    const maya = store.byId('m-maya')!;
    expect(maya.avatar.src).toBeTruthy();
    expect(maya.avatar.alt).toBe("Maya Okafor's headshot");
    expect(store.byId(old[0]!.id)!.avatar.src).toBe('data:image/png;base64,AAAA');
    // Their full profile too: an old short bio gives way to the full one (three or four paragraphs).
    expect(maya.bio.split('\n\n').length).toBeGreaterThanOrEqual(3);
    expect(maya.bio.length).toBeGreaterThan(400);
    localStorage.removeItem('ifc-demo-members-v1');
  });
});
