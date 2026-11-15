import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveSessionFor, useLiveStatus, type LiveStatusEntry } from '@/core/live/status';
import { Avatar } from './Avatar';
import { DateTile } from './DateTile';

const maya = { id: 'm-maya', handle: 'maya', displayName: 'Maya Okafor', avatar: { from: '#111', to: '#222', alt: '' } };
const entry = (over: Partial<LiveStatusEntry> = {}): LiveStatusEntry =>
  ({ id: 'live-1', spaceId: 'space-crew', hostId: 'm-maya', eventId: null, title: 'Office hours', startedAt: '2026-11-15T20:00:00Z', ...over });

afterEach(() => { useLiveStatus.getState().clear(); useLiveStatus.getState().setOpen(null); });

describe('the one LIVE status (Joey, 2026-11-15)', () => {
  it('a member, an event and a Space are live while any of their sessions is; the host counts inside a Space', () => {
    useLiveStatus.getState().replace([entry(), entry({ id: 'live-2', hostId: 'm-sam', eventId: 'e1', startedAt: '2026-11-15T20:05:00Z' })]);
    const s = useLiveStatus.getState().sessions;
    expect(liveSessionFor(s, { type: 'member', id: 'm-maya' })?.id).toBe('live-1');
    expect(liveSessionFor(s, { type: 'event', id: 'e1' })?.id).toBe('live-2');
    // Two sessions in one Space: the newest opens, and the Space stays live until both end.
    expect(liveSessionFor(s, { type: 'space', id: 'space-crew' })?.id).toBe('live-2');
    useLiveStatus.getState().end('live-2');
    expect(liveSessionFor(useLiveStatus.getState().sessions, { type: 'space', id: 'space-crew' })?.id).toBe('live-1');
    useLiveStatus.getState().end('live-1');
    expect(liveSessionFor(useLiveStatus.getState().sessions, { type: 'space', id: 'space-crew' })).toBeNull();
    expect(liveSessionFor(useLiveStatus.getState().sessions, { type: 'member', id: 'm-nobody' })).toBeNull();
  });

  it('an ended session never comes back from a fetch that was already on its way', () => {
    useLiveStatus.getState().replace([entry()]);
    useLiveStatus.getState().end('live-1');
    useLiveStatus.getState().replace([entry()]);
    expect(useLiveStatus.getState().sessions).toEqual({});
  });
});

describe('LIVE avatars', () => {
  it('show nothing extra while not live', () => {
    const { container } = render(<Avatar member={maya} size="lg" />);
    expect(container.querySelector('.live-badge')).toBeNull();
    expect(container.firstElementChild!.className).not.toContain('live-avatar');
  });

  it('a live member keeps the same rounded square and size, gets the red outline and badge, and a click opens the session', () => {
    const open = vi.fn();
    useLiveStatus.getState().setOpen(open);
    useLiveStatus.getState().replace([entry()]);
    const onLink = vi.fn();
    const { container } = render(<a href="/members/maya" onClick={onLink}><Avatar member={maya} size="lg" /></a>);
    const pic = container.querySelector('a > span')!;
    expect(pic.className).toContain('live-avatar');
    expect(pic.className).toContain('rounded-[22%]');
    expect(pic.className).toContain('size-20');
    expect(pic.querySelector('.live-badge')?.textContent).toBe('LIVE');
    expect(pic.querySelector('.live-badge-dot')).not.toBeNull();
    expect(screen.getByText(/live now: Office hours/)).toHaveClass('sr-only');
    fireEvent.click(pic);
    expect(open).toHaveBeenCalledWith('live-1');
    expect(onLink).not.toHaveBeenCalled();
  });

  it('a Space shows LIVE only when asked as a Space, and liveAs={null} turns it off', () => {
    useLiveStatus.getState().replace([entry()]);
    const space = { displayName: 'Crew Call', avatar: { from: '#111', to: '#222', alt: '' } };
    const { container, rerender } = render(<Avatar member={space} shape="square" liveAs={{ type: 'space', id: 'space-crew' }} />);
    expect(container.querySelector('.live-badge')).not.toBeNull();
    rerender(<Avatar member={space} shape="square" />);
    expect(container.querySelector('.live-badge')).toBeNull();
    rerender(<Avatar member={maya} liveAs={null} />);
    expect(container.querySelector('.live-badge')).toBeNull();
  });

  it('an event’s date tile shows LIVE while one of its sessions is live, and says so to screen readers', () => {
    useLiveStatus.getState().replace([entry({ eventId: 'e1' })]);
    render(<DateTile iso="2026-11-19T23:00:00Z" size="xl" eventId="e1" />);
    const tile = screen.getByRole('img', { name: /live now: Office hours/ });
    expect(tile.className).toContain('live-avatar');
    expect(tile.querySelector('.live-badge')).not.toBeNull();
    // The realtime "ended" clears it at once.
    act(() => useLiveStatus.getState().end('live-1'));
    expect(screen.getByRole('img', { name: 'Thursday, November 19' }).querySelector('.live-badge')).toBeNull();
  });
});
