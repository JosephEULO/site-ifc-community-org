/** The Code of Conduct's text, word for word from the current version's file (its title is left to the page). Version 1 is
 * src/legal/code-of-conduct-v1.md, Version 2 src/legal/code-of-conduct.md (switch kindness_code_v2, KC-002). */
import { useMemo } from 'react';
import { currentConduct } from '@/core/conduct';
import { splitTitle } from '@/core/legal';
import { MarkdownBlocks, parseMarkdown } from '@/core/legal/markdown';

export function useConductText() {
  const { source } = currentConduct();
  return useMemo(() => {
    const parts = splitTitle(source);
    return { title: parts.title, blocks: parseMarkdown(parts.body) };
  }, [source]);
}

export function ConductBody() {
  const { blocks } = useConductText();
  // The wording is English for now, so it reads left to right; the page around it follows the reader's language.
  return <div lang="en" dir="ltr"><MarkdownBlocks blocks={blocks} /></div>;
}
