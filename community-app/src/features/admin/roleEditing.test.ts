import { afterEach, describe, expect, it } from 'vitest';
import { buildViewer, editRole, getAuditLog, getMembers, renameRoleGroup } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { categories, departments, getRole, rankedRoleLabels, roles } from '@/core/taxonomy';

const admin = () => buildViewer('m-joseph');

afterEach(() => adminStore.reset());

describe('renaming and moving roles (Joey, 2026-11-12)', () => {
  it('only the super-admin can change roles, departments and categories', async () => {
    for (const id of [null, 'm-maya', 'm-sam']) {
      const v = buildViewer(id);
      expect((await editRole(v, 'gaffer', { label: 'Chief Lighting Tech', categoryId: 'filmmaker', department: 'lighting-grip' })).ok).toBe(false);
      expect((await renameRoleGroup(v, 'department', 'post', 'Post-production')).ok).toBe(false);
      expect((await renameRoleGroup(v, 'category', 'actor', 'Performer')).ok).toBe(false);
    }
    expect(getRole('gaffer')?.label).toBe('Gaffer');
  });

  it('renames a role: members keep it, the old name still finds it, and it is logged', async () => {
    const holder = (await getMembers({})).find((m) => m.roles.some((r) => r.roleId === 'editor'));
    const result = await editRole(admin(), 'editor', { label: 'Film Editor', categoryId: 'filmmaker', department: 'post' });
    expect(result.ok).toBe(true);
    expect(getRole('editor')).toMatchObject({ label: 'Film Editor', department: 'post' });
    expect(getRole('editor')?.aliases).toContain('editor');
    if (holder) {
      expect(holder.roles.some((r) => r.roleId === 'editor')).toBe(true);
      expect(rankedRoleLabels(holder.roles).map((r) => r.label)).toContain('Film Editor');
      expect((await getMembers({ query: 'editor' })).map((m) => m.id)).toContain(holder.id);
    }
    const log = (await getAuditLog(admin()))!;
    expect(log[0]).toMatchObject({ area: 'role', summary: 'Changed the role Editor' });
    expect(log[0]!.detail).toContain('Name: Editor → Film Editor');
  });

  it('moves a role to another category and department, or out of every department', async () => {
    expect((await editRole(admin(), 'props', { label: 'Props', categoryId: 'filmmaker', department: 'producing' })).ok).toBe(true);
    expect(getRole('props')).toMatchObject({ categoryId: 'filmmaker', department: 'producing' });
    expect((await editRole(admin(), 'props', { label: 'Props', categoryId: 'artist', department: '' })).ok).toBe(true);
    expect(getRole('props')?.department).toBeUndefined();
    const log = (await getAuditLog(admin()))!;
    expect(log[0]!.detail).toContain('Department: Producing → no department');
  });

  it('keeps names unique and each category with a role on offer', async () => {
    const dup = await editRole(admin(), 'grip', { label: 'gaffer', categoryId: 'filmmaker', department: 'lighting-grip' });
    expect(dup.ok ? [] : dup.errors).toContain('Another role already has that name.');
    expect((await editRole(admin(), 'grip', { label: 'G', categoryId: 'filmmaker', department: '' })).ok).toBe(false);
    expect((await editRole(admin(), 'grip', { label: 'Grip', categoryId: 'nope', department: '' })).ok).toBe(false);
    // Move every actor role but one out: the last one can't leave.
    const actorRoles = roles.filter((r) => r.categoryId === 'actor' && r.active).map((r) => ({ id: r.id, label: r.label }));
    for (const r of actorRoles.slice(1)) expect((await editRole(admin(), r.id, { label: r.label, categoryId: 'artist', department: '' })).ok).toBe(true);
    const last = actorRoles[0]!;
    expect((await editRole(admin(), last.id, { label: last.label, categoryId: 'artist', department: '' })).ok).toBe(false);
  });

  it('renames departments and categories without moving roles', async () => {
    const before = roles.filter((r) => r.department === 'post').map((r) => r.id);
    expect((await renameRoleGroup(admin(), 'department', 'post', 'Post-production')).ok).toBe(true);
    expect(departments.find((d) => d.id === 'post')?.label).toBe('Post-production');
    expect(roles.filter((r) => r.department === 'post').map((r) => r.id)).toEqual(before);
    expect((await renameRoleGroup(admin(), 'category', 'actor', 'Performer')).ok).toBe(true);
    expect(categories.find((c) => c.id === 'actor')?.label).toBe('Performer');
    expect((await renameRoleGroup(admin(), 'category', 'artist', 'performer')).ok).toBe(false);
    const log = (await getAuditLog(admin()))!;
    expect(log[0]).toMatchObject({ summary: 'Renamed the category Actor', detail: 'Actor → Performer' });
    adminStore.reset();
    expect(categories.find((c) => c.id === 'actor')?.label).toBe('Actor');
  });
});
