/**
 * An event's kind and status, in the language on screen (Languages module). The kinds are fixed choices saved in
 * English ("Rough Cuts", "Panel", ...); screens show them through these, by key, and fall back to the saved name.
 */
import { EVENT_STATUSES } from '@/core/api';
import type { CommunityEvent, EventStatus } from '@/core/types';
import { useT } from '@/core/i18n';

const key = (s: string) => s.replace(/[^A-Za-z0-9]/g, '');

export function useEventLabels() {
  const { t } = useT('events');
  return {
    /** The short name on the event's pill: "Workshop". */
    kind: (k: CommunityEvent['kind']) => t(`Kinds.${key(k)}`, { defaultValue: k }),
    /** The longer name in the form's list: "Panel or talk". */
    kindOption: (k: CommunityEvent['kind']) => t(`KindOptions.${key(k)}`, { defaultValue: k }),
    status: (s: EventStatus) => t(`Statuses.${s}`, { defaultValue: EVENT_STATUSES.find((x) => x.id === s)?.label ?? s }),
  };
}
