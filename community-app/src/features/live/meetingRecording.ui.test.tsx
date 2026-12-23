/** Recording a meeting (REC-001) in the meeting's own screen, with the real RealtimeRoom and a stand-in for the service. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import type { Meeting } from '@/core/live';
import { RealtimeMeetingRoom } from './RealtimeMeetingRoom';

vi.hoisted(() => { vi.resetModules(); });
const s = vi.hoisted(() => ({ recording: null as unknown, door: null as unknown, did: [] as string[], recorder: { started: 0, stopped: [] as number[] } }));
vi.mock('@/core/live', async (real) => ({ ...(await real<object>()), realtimeCall: async () => (s.door ? { status: 403, body: { error: 'x', needsConsent: true, ended: true, recording: s.door } } : { status: 200, body: { peers: [], recording: s.recording } }) }));
vi.mock('@/core/live/recordings', async (real) => ({
  ...(await real<object>()),
  askToRecord: async () => { s.did.push('ask'); return { ok: true, value: { id: 'r1' } }; },
  answerRecording: async (_: string, agree: boolean) => { s.did.push(agree ? 'agree' : 'no'); if (agree) s.door = null; return { ok: true, value: {} }; },
  startRecording: async () => { s.did.push('start'); return { ok: true, value: {} }; },
  stopRecording: async () => { s.did.push('stop'); return { ok: true, value: {} }; },
  finishRecording: async () => { s.did.push('finish'); return { ok: true, value: { kept: true } }; },
}));
vi.mock('@/core/live/meetingRecorder', () => ({
  recordingType: () => 'video/webm;codecs=vp8,opus',
  MeetingRecorder: class { start() { s.recorder.started += 1; } async stop(over: number) { s.recorder.stopped.push(over); return true; } },
}));

const meeting = (hostId: string) => ({ id: 'm1', title: 'Notes session', status: 'live', host: { id: hostId, displayName: 'Host', handle: 'h' }, space: { id: 's', slug: 's', name: 'S' }, inCall: 1 }) as unknown as Meeting;
const show = async (hostId: string) => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><RealtimeMeetingRoom meeting={meeting(hostId)} canRun={false} /></MemoryRouter></QueryClientProvider>);
  await userEvent.click(screen.getByRole('button', { name: 'Join meeting' }));
};
const news = (over: object) => ({ id: 'r1', status: 'asking', isHost: false, host: 'Hana Whitlock', agreed: false, keepDays: 30, ...over });

beforeEach(() => {
  s.recording = null; s.door = null; s.did = []; s.recorder = { started: 0, stopped: [] };
  vi.stubGlobal('RTCPeerConnection', class extends EventTarget { close() { /* nothing */ } });
  useSession.setState({ accountId: 'member' });
  adminStore.setModule('meeting_recording', true);
});
afterEach(() => { cleanup(); adminStore.setModule('meeting_recording', false); vi.unstubAllGlobals(); });

describe('recording a meeting', () => {
  it('only its host gets the button, and nobody with the switch off', async () => {
    await show('someone-else');
    await screen.findByRole('button', { name: 'Leave' });
    expect(screen.queryByRole('button', { name: 'Record meeting' })).not.toBeInTheDocument();
    cleanup();
    await show('m-maya');
    await userEvent.click(await screen.findByRole('button', { name: 'Record meeting' }));
    expect(s.did).toEqual(['ask']);
    cleanup(); adminStore.setModule('meeting_recording', false);
    await show('m-maya');
    await screen.findByRole('button', { name: 'Leave' });
    expect(screen.queryByRole('button', { name: 'Record meeting' })).not.toBeInTheDocument();
  });

  it('a member is asked; no REC sign until it runs; then the sign and a way out', async () => {
    s.recording = news({});
    await show('someone-else');
    expect(await screen.findByRole('alertdialog', { name: 'Hana Whitlock would like to record this meeting' })).toBeInTheDocument();
    expect(screen.queryByTestId('rec-sign')).not.toBeInTheDocument();
    s.recording = news({ status: 'recording', agreed: true });
    await userEvent.click(screen.getByRole('button', { name: 'I agree' }));
    expect(s.did).toEqual(['agree']);
    expect(await screen.findByTestId('rec-sign')).toBeInTheDocument();
    s.recording = news({ status: 'over', reason: 'withdrew', wasOn: true });
    await userEvent.click(screen.getByRole('button', { name: 'I changed my mind, stop recording' }));
    expect(s.did).toEqual(['agree', 'no']);
    expect(await screen.findByText('Someone changed their mind, so the recording stopped.')).toBeInTheDocument();
  });

  it('the host’s browser waits for everyone’s answer, then for everyone’s sign, before it records; over: it cuts what came after', async () => {
    s.recording = news({ isHost: true, agreed: true, waitingFor: ['Ben Achterberg'], people: [] });
    await show('m-maya');
    expect(await screen.findByText(/Still waiting for: Ben Achterberg/)).toBeInTheDocument();
    expect(s.did).toEqual([]);
    s.recording = news({ isHost: true, agreed: true, waitingFor: [], people: [], everyoneTold: false });
    await waitFor(() => expect(s.did).toEqual(['start']), { timeout: 6_000 });
    s.recording = news({ status: 'recording', isHost: true, agreed: true, waitingFor: [], people: [], everyoneTold: false });
    expect(await screen.findByTestId('rec-sign', {}, { timeout: 6_000 })).toBeInTheDocument();
    expect(s.recorder.started).toBe(0);
    s.recording = news({ status: 'recording', isHost: true, agreed: true, waitingFor: [], people: [], everyoneTold: true });
    await waitFor(() => expect(s.recorder.started).toBe(1), { timeout: 6_000 });
    s.recording = news({ status: 'over', isHost: true, reason: 'withdrew', wasOn: true, overForMs: 1_700 });
    expect(await screen.findByText(/The recording is saved/, {}, { timeout: 6_000 })).toBeInTheDocument();
    expect(s.recorder.stopped).toEqual([1_700]);
  }, 30_000);

  it('a host’s page that was loaded again stops the recording it can’t go on with', async () => {
    s.recording = news({ status: 'recording', isHost: true, agreed: true, everyoneTold: true, waitingFor: [], people: [] });
    await show('m-maya');
    await waitFor(() => expect(s.did).toEqual(['stop', 'finish']));
    expect(s.recorder.started).toBe(0);
  });

  it('arriving while it is recorded: outside until they agree', async () => {
    s.door = { id: 'r1', host: 'Hana Whitlock', keepDays: 30 };
    await show('someone-else');
    expect(await screen.findByText('This meeting is being recorded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave' })).not.toBeInTheDocument();
    s.recording = news({ status: 'recording', agreed: true });
    await userEvent.click(screen.getByRole('button', { name: 'Agree and join' }));
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeInTheDocument();
    expect(s.did).toEqual(['agree']);
  });
});
