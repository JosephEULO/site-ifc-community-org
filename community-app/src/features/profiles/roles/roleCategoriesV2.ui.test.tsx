/**
 * ROLES-002: the five role categories (Film Lover, Sponsor, Supporter, Industry, Learning) behind role_categories_v2,
 * which starts off. Off: the picker shows Actor, Artist and Filmmaker exactly as before and the new roles can't be found.
 * On: the new categories are there, Industry lists the existing Casting Director (one role, not a second), and the new
 * roles can be picked.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { categories, roles, getRole, roleSelectionSchemaFor } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';
import { RoleSlotPicker } from './RoleSlotPicker';

function Harness() {
  const [value, setValue] = useState<RoleSelection[]>([]);
  return <><RoleSlotPicker value={value} onChange={setValue} /><output data-testid="value">{JSON.stringify(value)}</output></>;
}
const browse = () => screen.getByRole('group', { name: 'Browse by category' });
const NEW = ['Film Lover', 'Sponsor', 'Supporter', 'Industry', 'Learning'];

afterEach(() => { cleanup(); adminStore.setModule('role_categories_v2', false); });

describe('role categories v2', () => {
  it('starts off and is in the off-by-default list', () => {
    expect(MODULES_OFF_BY_DEFAULT).toContain('role_categories_v2');
    expect(adminStore.isModuleOn('role_categories_v2')).toBe(false);
  });

  it('off: the picker shows only the categories from before, and search finds none of the new roles', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const names = within(browse()).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Actor', 'Artist', 'Filmmaker']);
    expect(categories.map((c) => c.id)).toEqual(['actor', 'artist', 'filmmaker']);
    expect(roles.some((r) => r.id === 'film-fan')).toBe(false);
    await user.type(screen.getByPlaceholderText(/search/i), 'Film Fan');
    expect(within(screen.getByRole('group', { name: 'Roles' })).queryByRole('button', { name: /^Film Fan/ })).toBeNull();
    // A member who already holds one still sees its name.
    expect(getRole('film-fan')?.label).toBe('Film Fan');
  });

  it('on: the five categories show; Industry lists the one Casting Director; a new role can be picked', async () => {
    adminStore.setModule('role_categories_v2', true);
    const user = userEvent.setup();
    render(<Harness />);
    const names = within(browse()).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Actor', 'Artist', 'Filmmaker', ...NEW]);
    await user.click(within(browse()).getByRole('button', { name: 'Industry' }));
    const list = screen.getByRole('group', { name: 'Roles' });
    const industry = within(list).getAllByRole('button').map((b) => b.textContent?.split(/\s{2,}/)[0]);
    expect(industry.some((n) => n?.startsWith('Casting Director'))).toBe(true);
    expect(roles.filter((r) => r.id === 'casting-director')).toHaveLength(1);
    await user.click(within(list).getByRole('button', { name: /^Agent or Manager/ }));
    await user.click(within(browse()).getByRole('button', { name: 'Film Lover' }));
    await user.click(within(screen.getByRole('group', { name: 'Roles' })).getByRole('button', { name: /^Film Fan/ }));
    expect(JSON.parse(screen.getByTestId('value').textContent!)).toEqual([{ roleId: 'agent-manager', rank: 1 }, { roleId: 'film-fan', rank: 2 }]);
  });

  it('turning it off again hides them, but a role a member keeps still passes the check', () => {
    adminStore.setModule('role_categories_v2', true);
    adminStore.setModule('role_categories_v2', false);
    expect(categories.map((c) => c.id)).toEqual(['actor', 'artist', 'filmmaker']);
    const pick = [{ roleId: 'film-fan', rank: 1 }];
    expect(roleSelectionSchemaFor([]).safeParse(pick).success).toBe(false);
    expect(roleSelectionSchemaFor(['film-fan']).safeParse(pick).success).toBe(true);
  });
});
