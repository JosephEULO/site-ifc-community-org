/** The app's copy of the hibernation rules matches the data service's (cloudflare/data/src/modules/hibernation.js). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INACTIVE_DAYS, WARN_DAYS_BEFORE } from './types';

const worker = readFileSync(resolve(process.cwd(), 'cloudflare/data/src/modules/hibernation.js'), 'utf8');

describe('hibernation rules', () => {
  it('match the data service', () => {
    expect(worker).toContain(`export const INACTIVE_DAYS = ${INACTIVE_DAYS};`);
    expect(worker).toContain(`export const WARN_DAYS_BEFORE = ${WARN_DAYS_BEFORE};`);
    expect(WARN_DAYS_BEFORE).toBeLessThan(INACTIVE_DAYS);
  });
});
