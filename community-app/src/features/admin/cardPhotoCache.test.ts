/** Front door v2: a card photo is asked for once per session of the Onboarding section, and let go when it leaves. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardPhotoUrl, clearCardPhotos } from './cardPhotoCache';

describe('card photo cache', () => {
  const had = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  afterEach(() => { Object.assign(URL, { createObjectURL: had.create, revokeObjectURL: had.revoke }); clearCardPhotos(); });

  it('asks once per card, and revokes every URL when cleared', async () => {
    let n = 0;
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: vi.fn(() => `blob:test/${++n}`), revokeObjectURL: revoke });
    const load = vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' }));
    const a = await cardPhotoUrl('admin:ob-1', load);
    const b = await cardPhotoUrl('admin:ob-1', load);
    expect(a).toBe('blob:test/1');
    expect(b).toBe(a);
    expect(load).toHaveBeenCalledTimes(1);
    await cardPhotoUrl('admin:ob-2', load);
    clearCardPhotos();
    await new Promise((r) => setTimeout(r, 0));
    expect(revoke.mock.calls.map((c) => c[0]).sort()).toEqual(['blob:test/1', 'blob:test/2']);
    // After leaving, the next visit asks again.
    await cardPhotoUrl('admin:ob-1', load);
    expect(load).toHaveBeenCalledTimes(3); // ob-1, ob-2, then ob-1 again
  });

  it('a card with no photo, or a failed request, gives null', async () => {
    expect(await cardPhotoUrl('admin:none', async () => null)).toBeNull();
    expect(await cardPhotoUrl('admin:broken', async () => { throw new Error('offline'); })).toBeNull();
  });
});
