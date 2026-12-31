/** Supabase has no Beta Builder scorecard: it is a Cloudflare data service feature. */
import type * as Mock from './mockBuilder';

const no = async () => ({ ok: false as const, errors: ['This needs the new data service.'] });
export const getMyScorecard: typeof Mock.getMyScorecard = async () => null;
export const setHideFromTop: typeof Mock.setHideFromTop = no;
export const setRewardPath: typeof Mock.setRewardPath = no;
export const getTopBuilders: typeof Mock.getTopBuilders = async () => [];
export const getBuilderBoard: typeof Mock.getBuilderBoard = async () => null;
export const adjustPoints: typeof Mock.adjustPoints = no;
export const decideReward: typeof Mock.decideReward = no;
export const reverseReward: typeof Mock.reverseReward = no;
