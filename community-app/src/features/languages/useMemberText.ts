/**
 * What a member wrote, in the reader's language (Languages module). Give it the item and its text; it answers the
 * text to show and what the "Translated from … · See original" line needs.
 *
 *  - Same language as the reader, or a language that can't be told: the original, nothing else.
 *  - Another language, automatic translation on (the site's switch and the reader's own): the saved or new translation.
 *  - The reader turned automatic translation off, or the service is out (allowance used up, down): the original with
 *    a Translate button. Nothing ever waits on the service: the original shows until a translation arrives.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { currentLanguage, STARTING_LANGUAGES, useT } from '@/core/i18n';
import { detectLanguage, rememberText, translateItem, type TranslateKind } from '@/core/translate';
import { useLanguageConfig, useMyLanguage } from './useLanguages';

export interface MemberText {
  /** The text to show now. */
  text: string;
  translated: boolean;
  /** The language it was written in, when known. */
  from: string | null;
  loading: boolean;
  /** Show the Translate button (automatic translation off for this reader, or the service was out). */
  canTranslate: boolean;
  translate: () => void;
  /** Toggle between the translation and the original. */
  toggle: () => void;
  showingOriginal: boolean;
}

export function useMemberText(kind: TranslateKind, id: string | undefined, field: string, text: string, lang?: string | null): MemberText {
  useT('languages'); // re-render when the reader changes language
  const { config } = useLanguageConfig();
  const { mine } = useMyLanguage();
  const to = currentLanguage();
  const from = (lang ?? detectLanguage(text ?? '')) || null;
  const [asked, setAsked] = useState(false);
  const [showingOriginal, setShowingOriginal] = useState(false);
  // The service doesn't translate from a newer language that is still switched off, so don't ask it to (LANG-015).
  const known = Boolean(from && (STARTING_LANGUAGES.includes(from) || config.languages.includes(from)));
  const differs = Boolean(id && text && from && from !== to && config.translateOn && config.languages.includes(to) && known);
  const auto = mine?.autoTranslate ?? true;
  const wanted = differs && (auto || asked);
  if (id && text) rememberText({ kind, id, field }, text);

  const { data, isFetching, refetch } = useQuery({
    queryKey: ['translation', kind, id, field, to, text],
    queryFn: () => translateItem({ kind, id: id!, field }, to),
    enabled: wanted,
    staleTime: Infinity,
    retry: false,
  });

  const ok = wanted && data?.status === 'ok' && typeof data.text === 'string';
  const out = data?.status === 'unavailable';
  return {
    text: ok && !showingOriginal ? data!.text! : text,
    translated: Boolean(ok),
    from: data?.from ?? from,
    loading: wanted && isFetching,
    canTranslate: differs && !ok && !isFetching && (!auto && !asked ? true : out),
    translate: () => { setAsked(true); setShowingOriginal(false); if (out) void refetch(); },
    toggle: () => setShowingOriginal((v) => !v),
    showingOriginal,
  };
}
