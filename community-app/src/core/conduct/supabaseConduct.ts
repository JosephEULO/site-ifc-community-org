/** Supabase has no Code of Conduct agreement: it is a Cloudflare data service feature. Nobody is asked to agree there. */
import type * as Mock from './mockConduct';

export const getConductStatus: typeof Mock.getConductStatus = async () => ({ on: false, version: '', agreed: true, agreedAt: null, previousVersion: null });
export const agreeToConduct: typeof Mock.agreeToConduct = async () => ({ ok: false, errors: ['The Kindness Code needs the new data service.'] });
export const getWelcomeFunnel: typeof Mock.getWelcomeFunnel = async () => null;
