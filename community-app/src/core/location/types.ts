import type { MemberPlace } from './places';

export interface SavedPlace extends MemberPlace { fromList: boolean }

/** One row of Admin's "Where members are": people (no demo or AI accounts) in one city. */
export interface PlaceCount { countryCode: string; region: string; city: string; members: number }
