/** The Code of Conduct's text, word for word from src/legal/code-of-conduct.md (its title is left to the page). */
import { useMemo } from 'react';
import { CONDUCT } from '@/core/conduct';
import { splitTitle } from '@/core/legal';
import { MarkdownBlocks, parseMarkdown } from '@/core/legal/markdown';

export function useConductText() {
  return useMemo(() => {
    const parts = splitTitle(CONDUCT.source);
    return { title: parts.title, blocks: parseMarkdown(parts.body) };
  }, []);
}

export function ConductBody() {
  const { blocks } = useConductText();
  // The wording is English for now; the page around it follows the reader's language.
  return <div lang="en"><MarkdownBlocks blocks={blocks} /></div>;
}
