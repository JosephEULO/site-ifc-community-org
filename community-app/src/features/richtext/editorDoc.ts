import { parseRichText, serializeRichText, type RichDoc } from '@/core/richtext';
import type { JSONContent } from '@tiptap/core';

/** Stored text -> editor content. */
export function toEditorDoc(text: string): JSONContent {
  const doc = parseRichText(text);
  return doc.content.length ? (doc as unknown as JSONContent) : { type: 'doc', content: [{ type: 'paragraph' }] };
}

/** Editor content -> stored text. Runs through the same parser on the server side. */
export function fromEditorDoc(json: JSONContent): string {
  return serializeRichText(json as unknown as RichDoc);
}
