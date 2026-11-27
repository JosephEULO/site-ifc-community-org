/**
 * Settings, Sign-in: the member's passkeys (Joey, Nov 27, 2026). Add one on this device, rename or remove one. Shown
 * only while the passkeys switch is on (Cloudflare only). Adding or removing asks for a recent sign-in, so a session
 * left open on a shared computer can't add a way in.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { addPasskey, listPasskeys, passkeysSupported, removePasskey, renamePasskey } from '@/core/auth/signInMore';
import { fmtDate, useT } from '@/core/i18n';
import { Button, ErrorList, Notice, TextField } from '@/design-system';
import { Row } from './SettingsParts';

export function PasskeysPanel() {
  const { t } = useT('settings');
  const queryClient = useQueryClient();
  const { data: passkeys = [] } = useQuery({ queryKey: ['passkeys'], queryFn: listPasskeys });
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['passkeys'] });

  async function run(task: () => Promise<{ ok: true } | { ok: false; errors: string[] }>, doneText: string) {
    setErrors([]); setDone(null); setBusy(true);
    const r = await task();
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    setDone(doneText);
    await refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-medium">{t('Passkeys.title')}</p>
        <p className="text-xs text-muted">{t('Passkeys.hint')}</p>
      </div>
      {passkeys.map((p) => (
        <Row key={p.id} label={p.name} hint={p.lastUsedAt ? t('Passkeys.lastUsed', { date: fmtDate(p.lastUsedAt) }) : t('Passkeys.added', { date: fmtDate(p.createdAt) })}>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setRenaming({ id: p.id, name: p.name })}>{t('Passkeys.rename')}</Button>
            <Button type="button" variant="danger" disabled={busy} onClick={() => void run(() => removePasskey(p.id), t('Passkeys.removed'))}>{t('Passkeys.remove')}</Button>
          </div>
        </Row>
      ))}
      {renaming && (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); const r = renaming; setRenaming(null); void run(() => renamePasskey(r.id, r.name), t('Passkeys.renamed')); }}>
          <div className="flex-1"><TextField label={t('Passkeys.newName')} value={renaming.name} maxLength={60} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} /></div>
          <Button type="submit" variant="secondary" disabled={busy || !renaming.name.trim()}>{t('Passkeys.save')}</Button>
        </form>
      )}
      {passkeysSupported() ? (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); void run(() => addPasskey(name.trim() || t('Passkeys.defaultName')), t('Passkeys.addedNow')).then(() => setName('')); }}>
          <div className="flex-1"><TextField label={t('Passkeys.nameLabel')} placeholder={t('Passkeys.namePlaceholder')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
          <Button type="submit" variant="secondary" disabled={busy}>{busy ? t('Passkeys.waiting') : t('Passkeys.add')}</Button>
        </form>
      ) : (
        <p className="text-sm text-muted">{t('Passkeys.notSupported')}</p>
      )}
      <ErrorList errors={errors} />
      {done && <Notice tone="success">{done}</Notice>}
    </div>
  );
}
