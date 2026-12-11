/** Turns the document tree back into the stored text format (see parse.ts). */
import { safeHref } from './parse';
import type { BlockNode, InlineNode, Mark, RichDoc } from './types';

/** Characters that would otherwise be read as formatting. */
function escapeText(text: string): string {
  return text.replace(/([\\*_[\]])/g, '\\$1');
}

/** Line starts that would otherwise become a heading, quote or list. */
function escapeLineStart(line: string): string {
  return line
    .replace(/^(\s*)(#{1,6}\s)/, '$1\\$2')
    .replace(/^(\s*)>/, '$1\\>')
    .replace(/^(\s*)([-+]\s)/, '$1\\$2')
    .replace(/^(\s*)(\d{1,9})([.)]\s)/, '$1$2\\$3');
}

type Simple = 'bold' | 'italic';
const DELIM: Record<Simple, string> = { bold: '**', italic: '*' };

function serializeRun(nodes: InlineNode[]): string {
  let out = '';
  const open: Simple[] = [];
  const closeTo = (keep: Simple[]) => {
    while (open.length && !keep.includes(open[open.length - 1]!)) out += DELIM[open.pop()!];
    // Close anything out of order too, then reopen what should stay.
    const stale = open.filter((m) => !keep.includes(m));
    if (stale.length) {
      const reopen: Simple[] = [];
      while (open.length) { const m = open.pop()!; out += DELIM[m]; if (keep.includes(m)) reopen.unshift(m); }
      for (const m of reopen) { out += DELIM[m]; open.push(m); }
    }
  };
  for (const node of nodes) {
    if (node.type === 'hardBreak') { closeTo([]); out += '\n'; continue; }
    if (node.type === 'mention') { closeTo([]); out += `@${node.attrs.id}`; continue; }
    const want = (node.marks ?? []).filter((m): m is { type: Simple } => m.type === 'bold' || m.type === 'italic').map((m) => m.type);
    closeTo(want);
    for (const m of (['bold', 'italic'] as Simple[]).filter((x) => want.includes(x) && !open.includes(x))) { out += DELIM[m]; open.push(m); }
    out += escapeText(node.text);
  }
  closeTo([]);
  return out;
}

function linkOf(node: InlineNode): string | null {
  if (node.type !== 'text') return null;
  const link = node.marks?.find((m): m is Extract<Mark, { type: 'link' }> => m.type === 'link');
  return link ? safeHref(link.attrs.href) : null;
}

export function serializeInline(nodes: InlineNode[] = []): string {
  let out = '';
  let i = 0;
  while (i < nodes.length) {
    const href = linkOf(nodes[i]!);
    if (!href) {
      const run: InlineNode[] = [];
      while (i < nodes.length && !linkOf(nodes[i]!)) run.push(nodes[i++]!);
      out += serializeRun(run);
      continue;
    }
    const run: InlineNode[] = [];
    while (i < nodes.length && linkOf(nodes[i]!) === href) run.push(nodes[i++]!);
    const label = serializeRun(run);
    const plain = run.map((n) => (n.type === 'text' ? n.text : '')).join('');
    out += plain === href && run.every((n) => n.type === 'text' && !(n.marks ?? []).some((m) => m.type !== 'link')) ? href : `[${label}](${href.replace(/\)/g, '%29')})`;
  }
  return out;
}

function inlineLines(nodes: InlineNode[] | undefined): string[] {
  return serializeInline(nodes).split('\n').map(escapeLineStart);
}

function serializeBlock(block: BlockNode, indent = ''): string {
  switch (block.type) {
    case 'paragraph':
      return inlineLines(block.content).map((l) => indent + l).join('\n');
    case 'heading':
      return `${indent}${block.attrs.level === 2 ? '##' : '###'} ${serializeInline(block.content).replace(/\n/g, ' ')}`;
    case 'blockquote':
      return block.content.map((b) => serializeBlock(b)).join('\n\n').split('\n').map((l) => `${indent}> ${l}`.trimEnd()).join('\n');
    case 'bulletList':
    case 'orderedList': {
      const start = block.type === 'orderedList' ? block.attrs?.start ?? 1 : 1;
      return block.content.map((item, idx) => {
        const marker = block.type === 'orderedList' ? `${start + idx}. ` : '- ';
        const pad = ' '.repeat(marker.length);
        const [first, ...rest] = item.content;
        const firstLines = first && first.type === 'paragraph' ? inlineLines(first.content) : [''];
        const lines = [`${indent}${marker}${firstLines[0] ?? ''}`, ...firstLines.slice(1).map((l) => `${indent}${pad}${l}`)];
        for (const child of rest) {
          if (child.type === 'bulletList' || child.type === 'orderedList') lines.push(serializeBlock(child, indent + pad));
          else if (child.type === 'paragraph') lines.push(...inlineLines(child.content).map((l) => `${indent}${pad}${l}`));
        }
        return lines.join('\n');
      }).join('\n');
    }
    case 'mediaEmbed':
      return indent + block.attrs.url;
  }
}

export function serializeRichText(doc: RichDoc): string {
  return doc.content
    .filter((b) => !(b.type === 'paragraph' && !(b.content ?? []).length))
    .map((b) => serializeBlock(b))
    .join('\n\n')
    .trim();
}
