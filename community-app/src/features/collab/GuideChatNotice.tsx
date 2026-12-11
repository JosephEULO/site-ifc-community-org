/**
 * The one-time notice when a member first opens a chat with a guide whose "AI" tag is switched off (Joey, 2026-11-14).
 * With the tag off, this and the line on the guide's page are the only places that say the guide is an AI; both stay
 * whatever the switch says, because people chatting one-to-one have to be told they're talking to an AI.
 * Remembered per member and guide in this browser; on another device it shows once more, which errs on telling.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/design-system';
import { Trans, useT } from '@/core/i18n';

const key = (memberId: string, guideId: string) => `ifc-guide-notice:${memberId}:${guideId}`;
function seen(memberId: string, guideId: string): boolean {
  try { return window.localStorage.getItem(key(memberId, guideId)) === '1'; } catch { return false; }
}
function remember(memberId: string, guideId: string) {
  try { window.localStorage.setItem(key(memberId, guideId), '1'); } catch { /* the notice shows again next time */ }
}

export function GuideChatNotice({ memberId, guideId, guideName }: { memberId: string; guideId: string; guideName: string }) {
  const [open, setOpen] = useState(() => !seen(memberId, guideId));
  const { t } = useT('collab');
  if (!open) return null;
  return (
    <div role="note" aria-label={t('GuideChatNotice.label', { name: guideName })} className="mx-3 mt-3 flex flex-wrap items-center gap-3 border border-projector/40 bg-projector-soft p-3 text-sm text-projector">
      <p className="min-w-0 flex-1"><Trans t={t} i18nKey="GuideChatNotice.body" values={{ name: guideName }} components={{ a: <Link to="/help" className="underline underline-offset-4" /> }} /></p>
      <Button type="button" variant="secondary" className="px-3 py-1 text-xs" onClick={() => { remember(memberId, guideId); setOpen(false); }}>{t('GuideChatNotice.gotIt')}</Button>
    </div>
  );
}

/**
 * Joey's standing rule (2026-11-16): every chat with an AI account, a demo person or any guide (AI tag on or off),
 * shows this one small line, always, with no way to close it.
 */
export function DemoAiLine() {
  const { t } = useT('collab');
  return <p role="note" className="border-b border-line px-4 py-1.5 text-xs text-muted">{t('common:aiReplies')}</p>;
}
