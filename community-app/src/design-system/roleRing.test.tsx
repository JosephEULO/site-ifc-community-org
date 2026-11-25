import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { Avatar } from './Avatar';

const base = { displayName: 'Jordan Ellis', avatar: { from: '#111', to: '#222', alt: '' } };

describe('avatar outlines in the primary role color (Joey, 2026-11-20)', () => {
  afterEach(() => adminStore.setModule('role_colors', false));

  it('shows nothing while Role colors is off', () => {
    adminStore.setModule('role_colors', false);
    const { container } = render(<Avatar member={{ ...base, roles: [{ roleId: 'cinematographer', rank: 1 }] }} />);
    expect(container.firstElementChild!.getAttribute('data-role-color')).toBeNull();
  });

  it('uses the primary role color while it is on, and keeps the rounded square', () => {
    adminStore.setModule('role_colors', true);
    const { container } = render(<Avatar member={{ ...base, roles: [{ roleId: 'producer', rank: 2 }, { roleId: 'cinematographer', rank: 1 }] }} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.getAttribute('data-role-color')).toBe('#D92D27');
    expect(el.className).toContain('rounded-[22%]');
    expect(el.title).toContain('Cinematographer');
  });

  it('is gray for a member with no role and for AI accounts', () => {
    adminStore.setModule('role_colors', true);
    const none = render(<Avatar member={{ ...base, roles: [] }} />);
    expect(none.container.firstElementChild!.getAttribute('data-role-color')).toBe('#8A8A8A');
    const ai = render(<Avatar member={{ ...base, isAi: true }} />);
    expect(ai.container.firstElementChild!.getAttribute('data-role-color')).toBe('#8A8A8A');
  });

  it('leaves pictures that are not members alone', () => {
    adminStore.setModule('role_colors', true);
    const { container } = render(<Avatar member={{ ...base, roles: [{ roleId: 'director', rank: 1 }] }} shape="square" />);
    expect(container.firstElementChild!.getAttribute('data-role-color')).toBeNull();
  });
});
