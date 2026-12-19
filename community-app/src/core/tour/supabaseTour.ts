/** Supabase has no guided tour: it is a Cloudflare data service feature. */
import type * as Mock from './mockTour';

export const getTourState: typeof Mock.getTourState = async () => null;
export const saveTourState: typeof Mock.saveTourState = async () => ({ ok: false, errors: ['This needs the new data service.'] });
