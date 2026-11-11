import { parseRichText } from './parse';
import { serializeRichText } from './serialize';

/**
 * What the server stores: the text parsed and written back out, so only the allowed
 * formatting, safe links and recognised players survive, whatever the client sent.
 */
export function normalizeRichText(source: string): string {
  return serializeRichText(parseRichText(source ?? ''));
}
