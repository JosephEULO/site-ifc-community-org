import clsx from 'clsx';
import { Fragment, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { getMemberByHandle } from '@/core/api/mockApi';
import { parseRichText, type BlockNode, type InlineNode, type Mark } from '@/core/richtext';
import { MediaEmbed } from './MediaEmbed';

/**
 * Shows a rich text value. It builds React elements from the parsed tree (never HTML strings),
 * so nothing a member writes can run as code. Headings start one level below the page's own
 * so they never outrank it. "@handle" becomes a profile link when the member exists.
 */
export function RichText({ text, className, size = 'md', embeds = true }: { text: string; className?: string; size?: 'sm' | 'md'; embeds?: boolean }) {
  const doc = useMemo(() => parseRichText(text), [text]);
  if (!doc.content.length) return null;
  return <div className={clsx('rich-text', size === 'sm' ? 'rich-text-sm' : 'rich-text-md', className)}>{doc.content.map((b, i) => <Block key={i} block={b} embeds={embeds} />)}</div>;
}

function Block({ block, embeds }: { block: BlockNode; embeds: boolean }): ReactNode {
  switch (block.type) {
    case 'paragraph':
      return <p><Inline nodes={block.content} /></p>;
    case 'heading':
      return block.attrs.level === 2 ? <h3><Inline nodes={block.content} /></h3> : <h4><Inline nodes={block.content} /></h4>;
    case 'blockquote':
      return <blockquote>{block.content.map((b, i) => <Block key={i} block={b} embeds={embeds} />)}</blockquote>;
    case 'bulletList':
    case 'orderedList': {
      const items = block.content.map((item, i) => <li key={i}>{item.content.map((b, j) => <Block key={j} block={b} embeds={embeds} />)}</li>);
      return block.type === 'bulletList' ? <ul>{items}</ul> : <ol start={block.attrs?.start}>{items}</ol>;
    }
    case 'mediaEmbed':
      return embeds ? <MediaEmbed url={block.attrs.url} /> : <p><ExternalLink href={block.attrs.url}>{block.attrs.url}</ExternalLink></p>;
  }
}

function Inline({ nodes = [] }: { nodes?: InlineNode[] }) {
  return <>{nodes.map((n, i) => <Fragment key={i}>{inline(n)}</Fragment>)}</>;
}

function inline(node: InlineNode): ReactNode {
  if (node.type === 'hardBreak') return <br />;
  if (node.type === 'mention') return <Mention handle={node.attrs.id} />;
  return (node.marks ?? []).reduceRight<ReactNode>((child, mark) => wrap(mark, child), node.text);
}

function wrap(mark: Mark, child: ReactNode): ReactNode {
  if (mark.type === 'bold') return <strong>{child}</strong>;
  if (mark.type === 'italic') return <em>{child}</em>;
  return <ExternalLink href={mark.attrs.href}>{child}</ExternalLink>;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{children}<span className="sr-only"> (opens in a new tab)</span></a>;
}

function Mention({ handle }: { handle: string }) {
  const member = getMemberByHandle(handle);
  if (!member) return <>@{handle}</>;
  return <Link to={`/members/${member.handle}`} className="mention" title={member.displayName}>@{member.handle}</Link>;
}
