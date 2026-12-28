/** Green Rooms exist only on the Cloudflare data service; on Supabase there are none, so nothing shows. */
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import type { GreenRoomState } from './types';

const NONE = 'Green Rooms aren’t available here.';
export function resetDemoGreenRooms() { /* nothing to reset */ }
export async function getGreenRoomState(_claimed: Viewer, _spaceId: string): Promise<GreenRoomState | null> { return null; }
export async function askToJoinGreenRoom(_claimed: Viewer, _spaceId: string, _message: string): Promise<WriteResult<null>> { return { ok: false, errors: [NONE] }; }
export async function withdrawGreenRoomRequest(_claimed: Viewer, _spaceId: string): Promise<WriteResult<null>> { return { ok: false, errors: [NONE] }; }
export async function answerGreenRoomRequest(_claimed: Viewer, _requestId: string, _accept: boolean): Promise<WriteResult<null>> { return { ok: false, errors: [NONE] }; }
