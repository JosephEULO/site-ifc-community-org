import { mergeConfig } from 'vitest/config';
import base from './vitest.config.mts';
// Runs the app's data calls against the community's real data service, on this machine, with an empty database.
const config = mergeConfig(base, { test: { testTimeout: 60e3, hookTimeout: 120e3 } });
config.test!.include = ['test/contract/*.test.ts'];
export default config;
