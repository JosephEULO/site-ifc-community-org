/**
 * The public text of a policy file: Team notes (HTML comments) and everything after the first "────" line (the
 * publication checklist) removed, then tidied. docs/legal/IFC_*.md keep the full files; src/legal/*.md hold only this
 * public text, so the notes never reach the app bundle that visitors download (Code check, Nov 20, Medium 3).
 * A test checks src/legal/<file> === publicText(docs/legal/<file>).
 */
export function publicText(source: string): string {
  const noNotes = source.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const cut = /^\s*─{4,}\s*$/m.exec(noNotes);
  const body = cut ? noNotes.slice(0, cut.index) : noNotes;
  return body
    .replace(/[ \t]+$/gm, '')
    .replace(/(\S) {2,}(?=\S)/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}
