import clsx from 'clsx';
import { createContext, Fragment, useContext, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { getMemberByHandle } from '@/core/api';
import { EVERYONE_HANDLE, parseRichText, type BlockNode, type InlineNode, type Mark } from '@/core/richtext';
import { MediaEmbed } from './MediaEmbed';
import { useT } from '@/core/i18n';

/**
 * Shows a rich text value. It builds React elements from the parsed tree (never HTML strings),
 * so nothing a member writes can run as code. Headings start one level below the page's own
 * so they never outrank it. "@handle" becomes a profile link when the member exists.
 *
 * `tagged`: on posts and comments, the handles actually tagged (milestone 3). Only those link; anyone
 * who couldn't be tagged, or removed their tag, shows as plain text.
 *
 * The text reads in its own direction whatever the page's (dir="auto": Arabic from the right, English from the left).
 * A tag is marked left to right, so its @ stays in front and it doesn't decide the direction of the words around it.
 */
export function RichText({ text, className, size = 'md', embeds = true, tagged }: { text: string; className?: string; size?: 'sm' | 'md'; embeds?: boolean; tagged?: string[] }) {
  const doc = useMemo(() => parseRichText(text), [text]);
  const tags = useMemo(() => (tagged ? new Set(tagged.map((h) => h.toLowerCase())) : undefined), [tagged]);
  if (!doc.content.length) return null;
  return (
    <TagContext.Provider value={tags}>
      <div dir="auto" className={clsx('rich-text', size === 'sm' ? 'rich-text-sm' : 'rich-text-md', className)}>{doc.content.map((b, i) => <Block key={i} block={b} embeds={embeds} />)}</div>
    </TagContext.Provider>
  );
}

const TagContext = createContext<Set<string> | undefined>(undefined);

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
  const { t } = useT('richtext');
  return <a href={href} dir={typeof children === 'string' && /^https?:/.test(children) ? 'ltr' : undefined} target="_blank" rel="noopener noreferrer nofollow ugc">{children}<span className="sr-only"> {t('newTab')}</span></a>;
}

function Mention({ handle }: { handle: string }) {
  const { t } = useT('richtext');
  const tags = useContext(TagContext);
  // @everyone is highlighted (not a link) only where an admin or moderator's @everyone notified everyone.
  if (handle === EVERYONE_HANDLE) return tags?.has(handle) ? <span dir="ltr" className="mention mention-everyone" title={t('Mention.everyoneNotified')}>@everyone</span> : <>@{handle}</>; // i18n-ignore: the @everyone handle
  if (tags) return tags.has(handle) ? <Link to={`/members/${handle}`} dir="ltr" className="mention">@{handle}</Link> : <>@{handle}</>;
  const member = getMemberByHandle(handle);
  if (!member) return <>@{handle}</>;
  return <Link to={`/members/${member.handle}`} dir="ltr" className="mention" title={member.displayName}>@{member.handle}</Link>;
}
