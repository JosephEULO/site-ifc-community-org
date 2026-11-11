/**
 * The rich text document shape. It matches the editor's JSON (ProseMirror/Tiptap node names),
 * so the same tree is loaded into the editor, rendered on the page and checked on the server.
 * Only these nodes and marks exist; anything else is dropped when text is parsed.
 */
export type Mark = { type: 'bold' } | { type: 'italic' } | { type: 'link'; attrs: { href: string } };

export type InlineNode =
  | { type: 'text'; text: string; marks?: Mark[] }
  | { type: 'hardBreak' }
  | { type: 'mention'; attrs: { id: string; label?: string | null } };

export type ListItemNode = { type: 'listItem'; content: BlockNode[] };

export type BlockNode =
  | { type: 'paragraph'; content?: InlineNode[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: InlineNode[] }
  | { type: 'blockquote'; content: BlockNode[] }
  | { type: 'bulletList'; content: ListItemNode[] }
  | { type: 'orderedList'; attrs?: { start?: number }; content: ListItemNode[] }
  | { type: 'mediaEmbed'; attrs: { url: string } };

export interface RichDoc {
  type: 'doc';
  content: BlockNode[];
}
