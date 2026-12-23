/**
 * Members' writing in the reader's language: drop-in wrappers that show the translation (when there is one) with the
 * "Translated from … · See original" line under it. TranslatedRichText for posts, comments, messages and long
 * descriptions; TranslatedText for one plain line (a summary, a headline).
 */
import type { ComponentProps } from 'react';
import { RichText } from '@/features/richtext/RichText';
import type { TranslateKind } from '@/core/translate';
import { TranslationBar } from './TranslationBar';
import { useMemberText } from './useMemberText';

type RichProps = Omit<ComponentProps<typeof RichText>, 'text'>;

export function TranslatedRichText({ kind, id, field = 'body', text, lang, barClassName, ...rich }: RichProps & { kind: TranslateKind; id: string; field?: string; text: string; lang?: string | null; barClassName?: string }) {
  const tr = useMemberText(kind, id, field, text, lang);
  return (
    <>
      <RichText text={tr.text} {...rich} />
      <TranslationBar tr={tr} className={barClassName} />
    </>
  );
}

export function TranslatedText({ kind, id, field, text, lang, as: Tag = 'p', className, barClassName }: { kind: TranslateKind; id: string; field: string; text: string; lang?: string | null; as?: 'p' | 'span' | 'div'; className?: string; barClassName?: string }) {
  const tr = useMemberText(kind, id, field, text, lang);
  return (
    <>
      <Tag dir="auto" className={className} lang={tr.translated && !tr.showingOriginal ? undefined : tr.from ?? undefined}>{tr.text}</Tag>
      <TranslationBar tr={tr} className={barClassName} />
    </>
  );
}
