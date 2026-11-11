/**
 * Parses the stored text format (a small Markdown subset) into the document tree.
 * Anything outside the subset stays as plain text, so the parser doubles as the sanitiser:
 * the only links it makes are http(s) and mailto, and the only embeds are ones embedFromUrl
 * recognises. Plain text written before rich text existed parses as paragraphs.
 *
 *   ## Heading        ### Subheading       > quote
 *   - bullet          1. numbered          (indent two spaces to nest)
 *   **bold**  *italic*  [label](https://…)  https://bare.link  @handle
 *   A video or audio link alone on its own line becomes a player.
 */
import { embedFromUrl } from './embeds';
import type { BlockNode, InlineNode, ListItemNode, Mark, RichDoc } from './types';

const HEADING = /^(#{1,6})\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const URL_ONLY = /^https?:\/\/\S+$/i;

export function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(href)) return href;
  if (!/^https?:\/\/[^\s]+$/i.test(href)) return null;
  try {
    const url = new URL(href);
    if (url.username || url.password) return null;
    return url.protocol === 'http:' || url.protocol === 'https:' ? href : null;
  } catch {
    return null;
  }
}

export function parseRichText(source: string): RichDoc {
  const lines = (source ?? '').replace(/\r\n?/g, '\n').split('\n');
  return { type: 'doc', content: parseBlocks(lines, 0) };
}

function parseBlocks(lines: string[], depth: number): BlockNode[] {
  const out: BlockNode[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: 'paragraph', content: parseInlineLines(para) });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed) { flush(); i++; continue; }

    if (URL_ONLY.test(trimmed) && embedFromUrl(trimmed)) {
      flush();
      out.push({ type: 'mediaEmbed', attrs: { url: trimmed } });
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading && depth < 4) {
      flush();
      out.push({ type: 'heading', attrs: { level: heading[1]!.length <= 2 ? 2 : 3 }, content: parseInline(heading[2]!.trim()) });
      i++;
      continue;
    }
    if (QUOTE.test(line) && depth < 4) {
      flush();
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) inner.push(QUOTE.exec(lines[i]!)![1]!), i++;
      const content = parseBlocks(inner, depth + 1).filter((b) => b.type !== 'mediaEmbed');
      if (content.length) out.push({ type: 'blockquote', content });
      continue;
    }
    const item = ITEM.exec(line);
    if (item && depth < 6 && item[1]!.length === 0) {
      flush();
      const block: string[] = [];
      while (i < lines.length) {
        const l = lines[i]!;
        if (!l.trim()) break;
        if (block.length && !ITEM.test(l) && !/^\s{2,}/.test(l)) break;
        block.push(l);
        i++;
      }
      out.push(...parseLists(block, depth));
      continue;
    }
    para.push(trimmed);
    i++;
  }
  flush();
  return out;
}

/** Turns consecutive list lines (all items start at indent 0) into one or more lists. */
function parseLists(block: string[], depth: number): BlockNode[] {
  const lists: BlockNode[] = [];
  let current: { ordered: boolean; start: number; items: { first: string; rest: string[] }[] } | null = null;
  for (const line of block) {
    const m = ITEM.exec(line);
    if (m && m[1]!.length === 0) {
      const ordered = /\d/.test(m[2]!);
      if (!current || current.ordered !== ordered) {
        if (current) lists.push(toList(current, depth));
        current = { ordered, start: ordered ? Number.parseInt(m[2]!, 10) || 1 : 1, items: [] };
      }
      current.items.push({ first: m[3]!, rest: [] });
    } else if (current?.items.length) {
      current.items[current.items.length - 1]!.rest.push(line);
    }
  }
  if (current) lists.push(toList(current, depth));
  return lists;
}

function toList(list: { ordered: boolean; start: number; items: { first: string; rest: string[] }[] }, depth: number): BlockNode {
  const items: ListItemNode[] = list.items.map(({ first, rest }) => {
    const indent = Math.min(...rest.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length), 99);
    const dedented = rest.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)![0].length)));
    const textLines = [first];
    let j = 0;
    while (j < dedented.length && !ITEM.test(dedented[j]!)) textLines.push(dedented[j]!.trim()), j++;
    const content: BlockNode[] = [{ type: 'paragraph', content: parseInlineLines(textLines) }];
    if (j < dedented.length) content.push(...parseLists(dedented.slice(j), depth + 1).filter((b) => b.type === 'bulletList' || b.type === 'orderedList'));
    return { type: 'listItem', content };
  });
  return list.ordered
    ? { type: 'orderedList', ...(list.start !== 1 ? { attrs: { start: list.start } } : {}), content: items }
    : { type: 'bulletList', content: items };
}

function parseInlineLines(lines: string[]): InlineNode[] {
  const out: InlineNode[] = [];
  lines.forEach((l, idx) => {
    if (idx > 0) out.push({ type: 'hardBreak' });
    out.push(...parseInline(l));
  });
  return out;
}

const ESCAPABLE = /[\\*_[\]()#>@`~!+\-.]/;
const BOUNDARY_BEFORE = /[\s([{"'“‘,;:!?]/;

/** Index of the closing delimiter, skipping escapes (and, for "*", skipping "**" pairs). */
function findCloser(text: string, from: number, delim: string): number {
  for (let i = from; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\') { i++; continue; }
    if (delim === '**' && text.startsWith('**', i)) return i;
    if (delim === '*' && ch === '*') {
      if (text[i + 1] === '*') { i++; continue; }
      return i;
    }
    if (delim === '_' && ch === '_' && (i + 1 >= text.length || /[\s.,;:!?)\]'"]/.test(text[i + 1]!))) return i;
  }
  return -1;
}

export function parseInline(text: string, marks: Mark[] = [], allowLinks = true): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = '';
  const push = (t: string, m: Mark[] = marks) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.type === 'text' && sameMarks(last.marks, m)) last.text += t;
    else out.push(m.length ? { type: 'text', text: t, marks: m } : { type: 'text', text: t });
  };
  const flush = () => { push(buf); buf = ''; };
  const has = (type: Mark['type']) => marks.some((m) => m.type === type);

  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const prev = i > 0 ? text[i - 1]! : ' ';
    if (ch === '\\' && i + 1 < text.length && ESCAPABLE.test(text[i + 1]!)) { buf += text[i + 1]; i += 2; continue; }

    if (text.startsWith('**', i) && !has('bold')) {
      const close = findCloser(text, i + 2, '**');
      if (close > i + 2) {
        flush();
        out.push(...parseInline(text.slice(i + 2, close), [...marks, { type: 'bold' }], allowLinks));
        i = close + 2;
        continue;
      }
    }
    if (ch === '*' && text[i + 1] !== '*' && !has('italic') && text[i + 1] && text[i + 1] !== ' ') {
      const close = findCloser(text, i + 1, '*');
      if (close > i + 1) {
        flush();
        out.push(...parseInline(text.slice(i + 1, close), [...marks, { type: 'italic' }], allowLinks));
        i = close + 1;
        continue;
      }
    }
    if (ch === '_' && BOUNDARY_BEFORE.test(prev) && !has('italic') && text[i + 1] && text[i + 1] !== ' ') {
      const close = findCloser(text, i + 1, '_');
      if (close > i + 1) {
        flush();
        out.push(...parseInline(text.slice(i + 1, close), [...marks, { type: 'italic' }], allowLinks));
        i = close + 1;
        continue;
      }
    }
    if (ch === '[' && allowLinks) {
      const m = /^\[((?:\\.|[^\]\\])+)\]\(([^)\s]+)\)/.exec(text.slice(i));
      const href = m ? safeHref(m[2]!) : null;
      if (m && href) {
        flush();
        out.push(...parseInline(m[1]!, [...marks, { type: 'link', attrs: { href } }], false));
        i += m[0].length;
        continue;
      }
    }
    if (allowLinks && (ch === 'h' || ch === 'H') && BOUNDARY_BEFORE.test(prev)) {
      const m = /^https?:\/\/[^\s<>"]+/i.exec(text.slice(i));
      if (m) {
        const url = m[0].replace(/[.,;:!?'")\]]+$/, '');
        const href = safeHref(url);
        if (href) {
          flush();
          push(url, [...marks, { type: 'link', attrs: { href } }]);
          i += url.length;
          continue;
        }
      }
    }
    if (ch === '@' && BOUNDARY_BEFORE.test(prev) && !has('link')) {
      const m = /^@([a-z0-9]+(?:-[a-z0-9]+)*)/i.exec(text.slice(i));
      if (m) {
        flush();
        out.push({ type: 'mention', attrs: { id: m[1]!.toLowerCase(), label: null } });
        i += m[0].length;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function sameMarks(a: Mark[] | undefined, b: Mark[]): boolean {
  const x = a ?? [];
  if (x.length !== b.length) return false;
  return x.every((m, idx) => m.type === b[idx]!.type && (m.type !== 'link' || (b[idx] as typeof m).attrs.href === m.attrs.href));
}
