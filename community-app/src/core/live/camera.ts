/**
 * Live from the camera (plan section 2l item 12), provider-neutral. The host's and viewers' screens talk to a
 * CameraAdapter; which provider sits behind it (Cloudflare Stream or Agora) isn't chosen yet. The preview uses the demo
 * adapter (no camera is opened, nothing is sent). The real site asks the live-pass Edge Function for a short-lived pass,
 * which answers "Not connected yet" until a provider is chosen; a provider's adapter drops in here without touching the
 * screens.
 */
export interface CameraAdapter {
  readonly name: string;
  /** False while nothing can actually be broadcast or watched. */
  readonly connected: boolean;
  readonly label: string;
  /** Ask for a pass for this session (host or viewer). */
  join(sessionId: string): Promise<{ ok: true; role: 'host' | 'viewer' } | { ok: false; error: string }>;
}

export const CAMERA_NOT_CONNECTED = 'Not connected yet: Live from the camera. No provider is chosen, so nothing is broadcast.';

export const demoCameraAdapter: CameraAdapter = {
  name: 'demo',
  connected: false,
  label: 'Preview only: no camera is opened and nothing is broadcast.',
  async join() { return { ok: true, role: 'viewer' }; },
};

/** The real site: the live-pass function decides the role and, for now, answers that no provider is connected. */
export function passCameraAdapter(callPass: (sessionId: string) => Promise<{ status: number; body: { role?: string; error?: string } }>): CameraAdapter {
  return {
    name: 'live-pass',
    connected: false,
    label: CAMERA_NOT_CONNECTED,
    async join(sessionId) {
      const { status, body } = await callPass(sessionId);
      if (status === 200 && (body.role === 'host' || body.role === 'viewer')) return { ok: true, role: body.role };
      return { ok: false, error: body.error ?? CAMERA_NOT_CONNECTED };
    },
  };
}
