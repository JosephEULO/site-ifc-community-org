/**
 * The preview's saved themes, as cloudflare/data/src/modules/memberThemes.js keeps them. Kept for this visit only (the
 * browser copy in the settings store is what the preview shows after a reload).
 */
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { isThemeId, type ThemeId } from './themes';

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 40;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
let saved = new Map<string, ThemeId | null>();

export function resetDemoThemes(): void { saved = new Map(); }

/** The member's saved theme: an id, null for "not chosen", or undefined when nothing could be read (keep the browser's). */
export function getMyTheme(claimed: Viewer): Promise<ThemeId | null | undefined> {
  const v = buildViewer(claimed.member?.id ?? null);
  if (!v.member || !adminStore.isModuleOn('member_themes')) return delay(undefined);
  return delay(saved.has(v.member.id) ? saved.get(v.member.id)! : undefined);
}

export function saveMyTheme(claimed: Viewer, id: ThemeId | null): Promise<WriteResult<ThemeId | null>> {
  const v = buildViewer(claimed.member?.id ?? null);
  if (!v.member) return delay({ ok: false, errors: ['Sign in first.'] });
  if (!adminStore.isModuleOn('member_themes')) return delay({ ok: false, errors: ['This feature is switched off right now.'] });
  if (id !== null && !isThemeId(id)) return delay({ ok: false, errors: ['That isn’t one of the themes.'] });
  saved.set(v.member.id, id);
  return delay({ ok: true, value: id });
}
