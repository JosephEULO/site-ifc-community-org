import { describe, expect, it } from 'vitest';
import { jobRoleIcon } from './jobRoleIcon';

const job = (title: string, department = 'Other') => ({ title, department });

describe('jobRoleIcon', () => {
  it('gives each role its own icon from the title', () => {
    expect(jobRoleIcon(job('DP for a short film'))).toBe('camera');
    expect(jobRoleIcon(job('Director of Photography, 3 days'))).toBe('camera');
    expect(jobRoleIcon(job('Camera operator'))).toBe('camera');
    expect(jobRoleIcon(job('Production sound mixer, 2 days'))).toBe('mic');
    expect(jobRoleIcon(job('Boom operator'))).toBe('mic');
    expect(jobRoleIcon(job('Sound editor'))).toBe('mic');
    expect(jobRoleIcon(job('Gaffer for a 3-day short'))).toBe('bulb');
    expect(jobRoleIcon(job('Editor for a music video'))).toBe('scissors');
    expect(jobRoleIcon(job('Colorist for a festival short'))).toBe('scissors');
    expect(jobRoleIcon(job('1st AD for a weekend shoot'))).toBe('clapper');
    expect(jobRoleIcon(job('Director for a branded piece'))).toBe('chair');
    expect(jobRoleIcon(job('Art director, indie feature'))).toBe('palette');
    expect(jobRoleIcon(job('Hair and makeup for a music video'))).toBe('brush');
    expect(jobRoleIcon(job('Wardrobe supervisor'))).toBe('hanger');
    expect(jobRoleIcon(job('Set PAs for a weekend shoot'))).toBe('walkie');
  });

  it('falls back to the department, then the briefcase', () => {
    expect(jobRoleIcon(job('Help needed Saturday', 'Lighting & Grip'))).toBe('bulb');
    expect(jobRoleIcon(job('Help needed Saturday', 'Art Department'))).toBe('palette');
    expect(jobRoleIcon(job('Help needed Saturday', 'Wardrobe'))).toBe('hanger');
    expect(jobRoleIcon(job('Help needed Saturday', 'Hair & Makeup'))).toBe('brush');
    expect(jobRoleIcon(job('Help needed Saturday', 'Production'))).toBe('walkie');
    expect(jobRoleIcon(job('Something else'))).toBe('jobs');
  });
});
