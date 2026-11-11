import { parseRichText } from './parse';
import type { BlockNode, InlineNode } from './types';

function inline(nodes: InlineNode[] = []): string {
  return nodes.map((n) => (n.type === 'text' ? n.text : n.type === 'hardBreak' ? '\n' : `@${n.attrs.id}`)).join('');
}

function block(b: BlockNode): string {
  switch (b.type) {
    case 'paragraph':
    case 'heading':
      return inline(b.content);
    case 'blockquote':
      return b.content.map(block).join('\n');
    case 'bulletList':
    case 'orderedList':
      return b.content.map((item) => item.content.map(block).join('\n')).join('\n');
    case 'mediaEmbed':
      return b.attrs.url;
  }
}

/** The words of a rich text value without formatting: for previews, search and counting. */
export function richTextPlain(source: string): string {
  return parseRichText(source).content.map(block).join('\n').trim();
}

/** Length as members see it (formatting characters don't count). */
export function richTextLength(source: string): number {
  return richTextPlain(source).length;
}

/** Everyone tagged in a rich text value (for notifications in Phase 2). */
export function mentionedHandlesIn(source: string): string[] {
  const out = new Set<string>();
  const walk = (nodes: (BlockNode | InlineNode)[] = []) => {
    for (const n of nodes) {
      if (n.type === 'mention') out.add(n.attrs.id);
      else if ('content' in n && Array.isArray(n.content)) walk(n.content as (BlockNode | InlineNode)[]);
    }
  };
  walk(parseRichText(source).content);
  return [...out];
}
