import { describe, expect, it } from 'vitest';
import { audienceNote, type ComposerRoom } from './audienceNote';

const rooms: ComposerRoom[] = [
  { id: 'open', name: 'Crew Call', visibility: 'public' },
  { id: 'mem', name: "Writers' Room", visibility: 'members' },
  { id: 'private', name: 'Shore Shorts', visibility: 'private' },
  { id: 'lab', name: 'Indie Film Lab', visibility: 'application' },
];

describe('audienceNote: the line under "Who can see this" (Joey, Nov 29)', () => {
  it('Public and Collective members', () => {
    expect(audienceNote('public', rooms)).toEqual({ key: 'Composer.privacyPublic' });
    expect(audienceNote('members', rooms)).toEqual({ key: 'Composer.privacyMembers' });
  });

  it("a Room follows the Room's own setting, the same rule the post is saved with", () => {
    expect(audienceNote('open', rooms)).toEqual({ key: 'Composer.privacyRoomPublic', room: 'Crew Call' });
    expect(audienceNote('mem', rooms)).toEqual({ key: 'Composer.privacyRoomMembers', room: "Writers' Room" });
    expect(audienceNote('private', rooms)).toEqual({ key: 'Composer.privacyRoom', room: 'Shore Shorts' });
    expect(audienceNote('lab', rooms)).toEqual({ key: 'Composer.privacyRoom', room: 'Indie Film Lab' });
  });

  it("a Room the box doesn't know still gets a true line", () => {
    expect(audienceNote('unknown-room', rooms)).toEqual({ key: 'Composer.privacyRoomUnknown' });
  });
});
