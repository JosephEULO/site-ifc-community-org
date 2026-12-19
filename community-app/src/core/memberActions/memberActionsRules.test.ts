/** The app's copy of the member-action rules matches the data service's (cloudflare/data/src/modules/memberActions.js). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_HOLD_DAYS, APPEAL_DAYS, L3_FIRST_DAYS, L3_REPEAT_DAYS, L4_REASONS, REASONS } from './types';

const worker = readFileSync(resolve(process.cwd(), 'cloudflare/data/src/modules/memberActions.js'), 'utf8');
const list = (xs: readonly string[]) => `[${xs.map((x) => `'${x}'`).join(', ')}]`;

describe('member-action rules', () => {
  it('match the data service', () => {
    expect(worker).toContain(`export const APPEAL_DAYS = ${APPEAL_DAYS};`);
    expect(worker).toContain(`export const AI_HOLD_DAYS = ${AI_HOLD_DAYS};`);
    expect(worker).toContain(`export const L3_FIRST_DAYS = ${L3_FIRST_DAYS};`);
    expect(worker).toContain(`export const L3_REPEAT_DAYS = ${L3_REPEAT_DAYS};`);
    expect(worker).toContain(`export const REASONS = ${list(REASONS)};`);
    expect(worker).toContain(`export const L4_REASONS = ${list(L4_REASONS)};`);
  });
});
