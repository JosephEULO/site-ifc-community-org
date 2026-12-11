/**
 * A small, safe Markdown reader for the legal policy pages (src/legal/*.md). It never builds HTML from text: every
 * piece becomes a React element, so nothing in a policy file can run as code. It covers what policy documents use:
 * headings, paragraphs (a single line break stays a line break, as the policy files are written), bulleted (-, *, •)
 * and numbered lists, quotes, rules, simple tables, bold, italic, inline code and links.
 * HTML comments (the placeholder note) are dropped. Anything else shows as plain text, exactly as written.
 */
import { Fragment, type ReactNode } from 'react';

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; id: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' }
  | { kind: 'table'; header: string[]; rows: string[][] };

/** A heading's anchor: lower case, letters and digits joined by hyphens ("1. Who we are" -> "1-who-we-are"). */
export function slugify(text: string): string {
  return text.toLowerCase().replace(/[*_`[\]()]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isTableRule = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const blocks: Block[] = [];
  const used = new Map<string, number>();
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'paragraph', text: para.join('\n') });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    const bullet = /^\s*[-*+•]\s+(.*)$/.exec(line);
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) { flush(); continue; }
    if (heading) {
      flush();
      const text = heading[2]!;
      const base = slugify(text);
      const n = used.get(base) ?? 0;
      used.set(base, n + 1);
      blocks.push({ kind: 'heading', level: heading[1]!.length as 1, text, id: n ? `${base}-${n}` : base });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); blocks.push({ kind: 'rule' }); continue; }
    if (/^\s*>/.test(line)) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quote.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      i--;
      blocks.push({ kind: 'quote', text: quote.join(' ') });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableRule(lines[i + 1]!)) {
      flush();
      const header = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) rows.push(cells(lines[i++]!));
      i--;
      blocks.push({ kind: 'table', header, rows });
      continue;
    }
    if (bullet || numbered) {
      flush();
      const ordered = !bullet;
      const items: string[] = [];
      const start = numbered ? Number(numbered[1]) : 1;
      const itemRe = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+•]\s+(.*)$/;
      while (i < lines.length) {
        const m = itemRe.exec(lines[i]!);
        if (m) { items.push(m[1]!); i++; continue; }
        // A wrapped line belongs to the item above it.
        if (lines[i]!.trim() && /^\s{2,}\S/.test(lines[i]!) && items.length) { items[items.length - 1] += ` ${lines[i]!.trim()}`; i++; continue; }
        break;
      }
      i--;
      blocks.push({ kind: 'list', ordered, start, items });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** Only web, email and same-site addresses become links; anything else stays as text. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:|mailto:)/i.test(h)) return h;
  if (/^\/(?!\/)/.test(h) || h.startsWith('#')) return h;
  return null;
}

const INLINE = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/;

export function renderInline(text: string, key = 'i'): ReactNode {
  if (text.includes('\n')) {
    return text.split('\n').map((line, j) => <Fragment key={`${key}-l${j}`}>{j > 0 && <br />}{renderInline(line, `${key}-l${j}`)}</Fragment>);
  }
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push(rest); break; }
    if (m.index) out.push(rest.slice(0, m.index));
    const k = `${key}-${n++}`;
    if (m[2] ?? m[3]) out.push(<strong key={k} className="font-semibold text-text">{renderInline((m[2] ?? m[3])!, k)}</strong>);
    else if (m[4] ?? m[5]) out.push(<em key={k}>{renderInline((m[4] ?? m[5])!, k)}</em>);
    else if (m[6]) out.push(<code key={k} className="bg-surface-2 px-1 text-[0.95em]">{m[6]}</code>);
    else {
      const href = safeHref(m[8]!);
      out.push(href ? <a key={k} href={href} className="text-tungsten underline underline-offset-2 hover:no-underline" {...(/^https?:/i.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{renderInline(m[7]!, k)}</a> : <Fragment key={k}>{m[7]}</Fragment>);
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

/** The policy as page content. The first level-1 heading is the page title, so it is left to the page. */
export function MarkdownBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        const k = `b${i}`;
        switch (b.kind) {
          case 'heading': {
            // The page title is the only h1, so any other top-level heading reads as h2.
            const Tag = `h${Math.min(6, Math.max(2, b.level))}` as 'h2';
            const size = b.level <= 2 ? 'mt-10 font-display text-2xl' : b.level === 3 ? 'mt-8 text-lg font-semibold' : 'mt-6 font-semibold';
            return <Tag key={k} id={b.id} className={`${size} scroll-mt-24 text-text`}>{renderInline(b.text, k)}</Tag>;
          }
          case 'paragraph': return <p key={k} className="mt-4">{renderInline(b.text, k)}</p>;
          case 'quote': return <blockquote key={k} className="mt-4 border-s-2 border-tungsten/60 ps-4 text-muted">{renderInline(b.text, k)}</blockquote>;
          case 'rule': return <hr key={k} className="my-8 border-line" />;
          case 'list': {
            const items = b.items.map((it, j) => <li key={j}>{renderInline(it, `${k}-${j}`)}</li>);
            return b.ordered
              ? <ol key={k} start={b.start} className="mt-4 list-decimal space-y-2 ps-6">{items}</ol>
              : <ul key={k} className="mt-4 list-disc space-y-2 ps-6">{items}</ul>;
          }
          case 'table': return (
            <div key={k} className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead><tr>{b.header.map((h, j) => <th key={j} scope="col" className="border border-line bg-surface-2 px-3 py-2 text-start font-semibold">{renderInline(h, `${k}-h${j}`)}</th>)}</tr></thead>
                <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, x) => <td key={x} className="border border-line px-3 py-2 align-top">{renderInline(c, `${k}-${j}-${x}`)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
      })}
    </>
  );
}
