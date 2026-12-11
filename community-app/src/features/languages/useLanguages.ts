/** The site's language settings and the viewer's own choice, read once and shared (react-query). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useViewer } from '@/core/auth/useViewer';
import { getLanguageConfig, getMyLanguage, type LanguageConfig, type MyLanguage } from '@/core/languages';

export const LANGUAGE_CONFIG_KEY = ['languages', 'config'] as const;
export const myLanguageKey = (memberId: string | null | undefined) => ['languages', 'mine', memberId ?? 'visitor'] as const;

const ENGLISH_ONLY: LanguageConfig = { module: false, languages: ['en'], autoTranslate: false, translateOn: false };

export function useLanguageConfig(): { config: LanguageConfig; loaded: boolean } {
  const { data, isSuccess } = useQuery({ queryKey: LANGUAGE_CONFIG_KEY, queryFn: getLanguageConfig, staleTime: 5 * 60_000 });
  return { config: data ?? ENGLISH_ONLY, loaded: isSuccess };
}

export function useMyLanguage(): { mine: MyLanguage | null; loaded: boolean; memberId: string | null } {
  const { viewer } = useViewer();
  const memberId = viewer.member?.id ?? null;
  const { data, isSuccess } = useQuery({
    queryKey: myLanguageKey(memberId),
    queryFn: () => getMyLanguage(viewer),
    enabled: Boolean(memberId),
    staleTime: 5 * 60_000,
  });
  return { mine: memberId ? data ?? null : null, loaded: !memberId || isSuccess, memberId };
}

export function useRefreshLanguages() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['languages'] });
}
