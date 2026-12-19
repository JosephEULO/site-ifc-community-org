/**
 * Beta Builder scorecard (switch beta_builder_scorecard, off to start; owner, Dec 2026): points for feedback the team has
 * reviewed, levels, and rewards (a badge, perks, and free membership time the Super Admin approves). The preview uses
 * ./mockBuilder.ts; the rules are in ./types.ts and cloudflare/data/src/modules/builder.js.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflareBuilder';
import * as mock from './mockBuilder';
import * as live from './supabaseBuilder';

export * from './types';
export { resetDemoBuilder, demoBuilderAudit, demoBuilderNotes, builderParticipated } from './mockBuilder';

const api = chooseBackend({
  getMyScorecard: mock.getMyScorecard, setHideFromTop: mock.setHideFromTop, setRewardPath: mock.setRewardPath, getTopBuilders: mock.getTopBuilders,
  getBuilderBoard: mock.getBuilderBoard, adjustPoints: mock.adjustPoints, decideReward: mock.decideReward, reverseReward: mock.reverseReward,
}, live, cf);
export const { getMyScorecard, setHideFromTop, setRewardPath, getTopBuilders, getBuilderBoard, adjustPoints, decideReward, reverseReward } = api;

export const scorecardOn = () => adminStore.isModuleOn('beta_builder_scorecard');
