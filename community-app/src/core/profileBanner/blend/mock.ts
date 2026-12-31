/** DEMO for the preview and the tests: the same rules as the data service, kept in this tab only. */
import { buildViewer } from '../../api/mockApi';
import { shownConnectionsOf } from '../../connections/mockConnections';
import { wonChallengeAwards } from '../../challenges/mockChallenges';
import { blockedBetween, listFilms } from '../../collab/mockCollab';
import type { FilmLaurel } from '../../collab/types';
import type { WriteResult } from '../../profile/schema';
import type { Viewer } from '../../types';
import { BANNER_FACES, NO_BLEND, type BannerBlend } from './types';

const trusted = (claimed: Viewer): Viewer => buildViewer(claimed.member?.id ?? null);
/** Members who hide their connections. */
const hidden = new Set<string>();
const OURS = 'indie film collective';

async function laurelsOf(viewer: Viewer, memberId: string): Promise<FilmLaurel[]> {
  const films = (await Promise.all([listFilms(viewer, 'screening'), listFilms(viewer, 'rough_cut')])).flat().filter((f) => f.status === 'listed');
  const own = (f: (typeof films)[number]) => f.owner.id === memberId;
  const all: FilmLaurel[] = [
    ...films.filter((f) => own(f) || (!blockedBetween(memberId, f.owner.id) && f.details?.people.some((p) => p.member?.id === memberId))).flatMap((f) => f.details?.laurels ?? []),
    ...films.filter(own).flatMap((f) => f.awards.map((a) => ({ award: a.title, festival: OURS, year: new Date(f.listedAt ?? f.createdAt).getUTCFullYear() }))),
    ...wonChallengeAwards(memberId),
  ];
  const seen = new Set<string>();
  return all.filter((l) => {
    const k = `${l.award}|${l.festival}|${l.year ?? ''}`.toLowerCase();
    return seen.has(k) ? false : (seen.add(k), true);
  }).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, 12);
}

export async function getBannerBlend(claimed: Viewer, memberId: string): Promise<BannerBlend> {
  const viewer = trusted(claimed);
  const me = viewer.member?.id;
  if (!me) return NO_BLEND;
  const mine = me === memberId;
  const open = mine || (!hidden.has(memberId) && !blockedBetween(me, memberId));
  const list = open ? shownConnectionsOf(memberId)?.filter((m) => !blockedBetween(memberId, m.id) && (mine || (!hidden.has(m.id) && !blockedBetween(me, m.id)))) : null;
  return {
    connections: list ? { count: list.length, faces: list.slice(0, BANNER_FACES.wide).map((m) => ({ id: m.id, handle: m.handle, displayName: m.displayName, avatar: m.avatar })) } : null,
    laurels: await laurelsOf(viewer, memberId),
    ...(mine ? { showConnections: !hidden.has(memberId) } : {}),
  };
}

/** The asker's own "Show my connections"; null when it can't be read. */
export async function getShowConnections(claimed: Viewer): Promise<boolean | null> {
  const me = trusted(claimed).member?.id;
  return me ? !hidden.has(me) : null;
}

export async function setShowConnections(claimed: Viewer, show: boolean): Promise<WriteResult<boolean>> {
  const me = trusted(claimed).member?.id;
  if (!me) return { ok: false, errors: [] };
  if (show) hidden.delete(me); else hidden.add(me);
  return { ok: true, value: show };
}

/** Tests: everyone shows their connections again. */
export function resetDemoBlend(): void { hidden.clear(); }
