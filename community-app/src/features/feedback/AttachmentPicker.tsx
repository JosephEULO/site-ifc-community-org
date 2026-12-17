import { useEffect, useRef, useState } from 'react';
import { addAttachments, attachmentKind, attachmentLink, ATTACHMENT_ACCEPT, MAX_ATTACHMENTS, uploadAttachment, type Attachment } from '@/core/feedback';
import { useT } from '@/core/i18n';
import type { Viewer } from '@/core/types';
import { Icon } from '@/design-system';
import { labelClass } from '@/features/admin/AdminDialog';

/**
 * Up to five screenshots and files for a bug report or an idea (owner, Dec 2026): images show a small preview, other
 * files their name. Checked here first (type, 10 MB, five at most); the media service and the data service check again.
 */
export function AttachmentPicker({ files, onChange, onErrors, disabled }: { files: File[]; onChange: (f: File[]) => void; onErrors: (e: string[]) => void; disabled: boolean }) {
  const { t } = useT('feedback');
  const input = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<(string | null)[]>([]);
  useEffect(() => {
    const urls = files.map((f) => (attachmentKind(f)?.kind === 'image' ? URL.createObjectURL(f) : null));
    setPreviews(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);
  const add = (picked: FileList | null) => {
    const { files: next, problems } = addAttachments(files, Array.from(picked ?? []));
    onChange(next);
    onErrors(problems.map((p) => t(`Attach.problem.${p.problem}`, { name: p.name, max: MAX_ATTACHMENTS })));
    if (input.current) input.current.value = '';
  };
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className={labelClass}>{t('Attach.label')}</legend>
      <p className="text-xs text-muted">{t('Attach.hint', { max: MAX_ATTACHMENTS })}</p>
      {files.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('Attach.chosen')}>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex min-w-0 items-center gap-3 border border-line p-2">
              {previews[i] ? <img src={previews[i]!} alt="" className="size-12 shrink-0 border border-line object-cover" /> : <Icon name="resources" className="size-5 shrink-0 text-muted" />}
              <span className="min-w-0 flex-1 truncate text-sm">{f.name}</span>
              <button type="button" aria-label={t('Attach.remove', { name: f.name })} onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="inline-flex size-9 shrink-0 items-center justify-center border border-line text-base leading-none hover:border-tungsten focus-visible:outline focus-visible:outline-2 focus-visible:outline-tungsten">×</button>
            </li>
          ))}
        </ul>
      )}
      {files.length < MAX_ATTACHMENTS && (
        <label className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 border border-line px-3 py-2 text-sm hover:border-tungsten focus-within:outline focus-within:outline-2 focus-within:outline-tungsten">
          <Icon name="image" className="size-4" />{t('Attach.add')}
          <input ref={input} type="file" accept={ATTACHMENT_ACCEPT} multiple className="sr-only" onChange={(e) => add(e.target.files)} />
        </label>
      )}
    </fieldset>
  );
}

/** Puts every chosen file up, in order; stops at the first that fails and says which. */
export async function uploadAll(viewer: Viewer, files: File[], failed: (name: string, error: string) => string): Promise<{ ok: true; value: Attachment[] } | { ok: false; error: string }> {
  const out: Attachment[] = [];
  for (const f of files) {
    const r = await uploadAttachment(viewer, f);
    if (!r.ok) return { ok: false, error: failed(f.name, r.errors.join(' ')) };
    out.push(r.value);
  }
  return { ok: true, value: out };
}

/** The attachments on a report or an idea, for the team or its author: each opens through a short-lived link. */
export function AttachmentList({ items }: { items: Attachment[] }) {
  const { t } = useT('feedback');
  if (!items.length) return null;
  const open = async (a: Attachment) => {
    const url = await attachmentLink(a);
    if (url) window.open(url, '_blank', 'noopener');
  };
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('Attach.list')}>
      {items.map((a) => (
        <li key={a.path}>
          <button type="button" onClick={() => void open(a)} className="inline-flex min-h-9 max-w-[16rem] items-center gap-1 border border-line px-2 py-1 text-xs hover:border-tungsten">
            <Icon name={a.bucket === 'post-images' ? 'image' : 'resources'} className="size-3.5 shrink-0" /><span className="truncate">{a.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
