/**
 * What may be attached to a bug report or an idea: up to five screenshots and files, each up to 10 MB. Screenshots
 * (PNG, JPEG, WebP, GIF) go up as private post images; files (PDF, text and log files, MP4, MOV and WebM clips) go to
 * the private feedback-files bucket. Checked here first; the media service checks the bytes and the data service the
 * paths again.
 */
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const FILE_EXTS: Record<string, string[]> = {
  pdf: ['application/pdf'], txt: ['text/plain', ''], log: ['text/plain', 'text/x-log', ''],
  mp4: ['video/mp4'], mov: ['video/quicktime'], webm: ['video/webm'],
};
/** The accept= list for the file picker. */
export const ATTACHMENT_ACCEPT = [...IMAGE_TYPES, 'application/pdf', 'text/plain', '.txt', '.log', 'video/mp4', 'video/quicktime', 'video/webm'].join(',');

export type AttachmentKind = 'image' | 'file';
const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');

/** Whether a picked file can be attached, and how: an image, a file (with its extension), or not at all. */
export function attachmentKind(file: Pick<File, 'name' | 'type'>): { kind: AttachmentKind; ext: string } | null {
  if (IMAGE_TYPES.includes(file.type)) return { kind: 'image', ext: extOf(file.name) };
  const ext = extOf(file.name);
  const types = FILE_EXTS[ext];
  return types && types.includes(file.type) ? { kind: 'file', ext } : null;
}

export type AttachmentProblem = 'type' | 'size' | 'count';
/** Adds picked files to the ones already chosen; says which were left out and why. */
export function addAttachments<T extends Pick<File, 'name' | 'type' | 'size'>>(current: T[], picked: T[]): { files: T[]; problems: { name: string; problem: AttachmentProblem }[] } {
  const files = [...current];
  const problems: { name: string; problem: AttachmentProblem }[] = [];
  for (const f of picked) {
    if (!attachmentKind(f)) problems.push({ name: f.name, problem: 'type' });
    else if (f.size > MAX_ATTACHMENT_BYTES) problems.push({ name: f.name, problem: 'size' });
    else if (files.length >= MAX_ATTACHMENTS) problems.push({ name: f.name, problem: 'count' });
    else files.push(f);
  }
  return { files, problems };
}
