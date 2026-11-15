import { useMemo } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { visibleModules } from '@/core/modules/registry';

/**
 * Which sections this viewer can see right now, by module id ('projects', 'events', 'rough-cuts', 'lab', 'talent'...).
 * A module the Super Admin switched off, or one that's for members only, isn't in the set, so the Home page
 * leaves out its tile, tab or card.
 */
export function useHomeModules(): Set<string> {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion); // re-read after the Super Admin flips a switch
  return useMemo(() => new Set(visibleModules(viewer).map((m) => m.id)), [viewer, version]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The first word of a member's name, for "Welcome back, Joseph." */
export function firstName(displayName: string | undefined): string | undefined {
  return displayName?.trim().split(/\s+/)[0] || undefined;
}
