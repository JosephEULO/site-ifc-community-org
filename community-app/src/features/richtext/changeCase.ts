/**
 * Change case in the rich text editor (Joey, 2026-11-14): UPPERCASE, lowercase or Title Case
 * on the selected text, keeping its bold, italic and links. Tags (@names) and players are left
 * as they are. Each press moves on to the next case, like Shift+F3 in Word.
 */
import type { Editor } from '@tiptap/react';

export type CaseMode = 'upper' | 'lower' | 'title';

export const CASE_LABEL: Record<CaseMode, string> = { upper: 'UPPERCASE', lower: 'lowercase', title: 'Title Case' };

const isWordChar = (ch: string) => /[\p{L}\p{N}'’]/u.test(ch);

/** The case the next press gives: anything mixed becomes UPPERCASE, then lowercase, then Title Case. */
export function nextCase(text: string): CaseMode {
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (!letters) return 'upper';
  if (letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return 'lower';
  if (letters === letters.toLowerCase()) return 'title';
  return 'upper';
}

/** Applies a case to one run of text. `before` is the character just before it, so Title Case knows where words start. */
export function applyCase(text: string, mode: CaseMode, before = ''): string {
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'lower') return text.toLowerCase();
  let prev = before;
  let out = '';
  for (const ch of text) {
    out += isWordChar(prev) ? ch.toLowerCase() : ch.toUpperCase();
    prev = ch;
  }
  return out;
}

/**
 * Changes the case of the selection (or of the word at the cursor when nothing is selected).
 * Returns the case it applied, or null when there was no text to change.
 */
export function changeSelectionCase(editor: Editor): CaseMode | null {
  const { state } = editor;
  let { from, to } = state.selection;
  if (from === to) {
    const $pos = state.doc.resolve(from);
    const text = $pos.parent.textBetween(0, $pos.parent.content.size, undefined, '￼');
    let start = $pos.parentOffset;
    let end = $pos.parentOffset;
    while (start > 0 && isWordChar(text[start - 1]!)) start--;
    while (end < text.length && isWordChar(text[end]!)) end++;
    if (start === end) return null;
    from = $pos.start() + start;
    to = $pos.start() + end;
  }
  const runs: { start: number; end: number; text: string; marks: readonly unknown[] }[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !node.text) return;
    const start = Math.max(from, pos);
    const end = Math.min(to, pos + node.text.length);
    if (end > start) runs.push({ start, end, text: node.text.slice(start - pos, end - pos), marks: node.marks });
  });
  if (!runs.length) return null;
  const mode = nextCase(runs.map((r) => r.text).join(''));
  const tr = state.tr;
  // Work from the end so earlier positions stay put even if a letter changes length (ß becomes SS).
  for (const run of [...runs].reverse()) {
    const $start = state.doc.resolve(run.start);
    const before = run.start > $start.start() ? state.doc.textBetween(run.start - 1, run.start, undefined, '￼') : '';
    const next = applyCase(run.text, mode, before);
    if (next !== run.text) tr.replaceWith(run.start, run.end, state.schema.text(next, run.marks as never));
  }
  if (!tr.docChanged) return mode;
  // Keep the same text selected so another press moves on to the next case.
  const mappedFrom = tr.mapping.map(from, -1);
  const mappedTo = tr.mapping.map(to, 1);
  editor.view.dispatch(tr);
  editor.chain().focus().setTextSelection({ from: mappedFrom, to: mappedTo }).run();
  return mode;
}
