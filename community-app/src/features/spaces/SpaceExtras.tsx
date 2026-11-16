import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { getMembers } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { cancelSpaceInvite, cleanTopics, getSpaceDirectory, inviteToSpace, listSentSpaceInvites, markSpaceRead, saveSpaceTopics, TOPIC_LIMIT } from '@/core/spacesDir';
import type { Space } from '@/core/types';
import { Avatar, Button, Card } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { Trans, useT } from '@/core/i18n';

/** Opening one of your Spaces clears its new-post dot on the Spaces page (Joey's mockup 07). */
export function useMarkSpaceRead(space: Space | undefined) {
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const isMine = Boolean(space && viewer.spaceIds.includes(space.id));
  useEffect(() => {
    if (!space || !isMine) return;
    void markSpaceRead(viewer, space.id).then(() => queryClient.invalidateQueries({ queryKey: ['space-directory'] }));
    // Once per Space opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [space?.id, isMine]);
}

/**
 * Personal invites (Joey's mockup 07): a Space's moderators pick a member and send them an invite, which waits in
 * their My Invites tab. It's the way into a private Space. Shown above the invite links.
 */
export function InviteMemberCard({ space }: { space: Space }) {
  const { viewer, account } = useViewer();
  const { t } = useT('spaces');
  const queryClient = useQueryClient();
  const searchId = useId();
  const noteId = useId();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ id: string; displayName: string } | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = query.trim();
  const { data: found = [] } = useQuery({ queryKey: ['invite-search', q], queryFn: () => getMembers({ query: q }), enabled: q.length >= 2 && !picked });
  const { data: waiting = [] } = useQuery({ queryKey: ['sent-space-invites', space.id, account.id], queryFn: () => listSentSpaceInvites(viewer, space.id) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['sent-space-invites', space.id] });
  const choices = found.filter((m) => m.id !== viewer.member?.id && !m.isAi && !waiting.some((w) => w.invitee?.id === m.id)).slice(0, 6);

  return (
    <Card className="flex flex-col gap-4 p-5 sm:p-6">
      <div>
        <h2 className="font-display text-3xl">{t('InviteMemberCard.title')}</h2>
        <p className="mt-1 text-sm text-muted">
          {space.visibility === 'private' ? t('InviteMemberCard.introPrivate') : t('InviteMemberCard.intro')}
        </p>
      </div>
      <form className="flex flex-col gap-3" onSubmit={async (e) => {
        e.preventDefault();
        if (!picked) return setErrors([t('InviteMemberCard.chooseMember')]);
        setBusy(true);
        const result = await inviteToSpace(viewer, space.id, picked.id, note);
        setBusy(false);
        if (!result.ok) return setErrors(result.errors);
        setErrors([]);
        setSent(picked.displayName);
        setPicked(null); setQuery(''); setNote('');
        refresh();
      }}>
        {picked ? (
          <div className="flex items-center justify-between gap-3 border border-tungsten/60 bg-surface-2 px-3 py-2.5 text-sm">
            <span className="min-w-0 break-words"><Trans t={t} i18nKey="InviteMemberCard.inviting" values={{ name: picked.displayName }} components={{ b: <strong /> }} /></span>
            <button type="button" className="label-caps text-tungsten hover:underline" onClick={() => setPicked(null)}>{t('InviteMemberCard.change')}</button>
          </div>
        ) : (
          <label htmlFor={searchId} className={labelClass}>
            {t('InviteMemberCard.member')}
            <input id={searchId} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setSent(null); }} placeholder={t('InviteMemberCard.searchPlaceholder')} className={inputClass} autoComplete="off" />
          </label>
        )}
        {!picked && q.length >= 2 && (
          <ul aria-label={t('InviteMemberCard.matching')} className="flex flex-col border border-line">
            {choices.length === 0 && <li className="px-3 py-2.5 text-sm text-muted">{t('InviteMemberCard.noMatch')}</li>}
            {choices.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => setPicked({ id: m.id, displayName: m.displayName })} className="flex w-full items-center gap-3 px-3 py-2 text-start text-sm hover:bg-surface-2">
                  <Avatar member={m} size="sm" className="size-7" />
                  {m.displayName}
                </button>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor={noteId} className={labelClass}>
          {t('InviteMemberCard.note')}
          <input id={noteId} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t('InviteMemberCard.notePlaceholder')} className={inputClass} />
        </label>
        <Errors errors={errors} />
        {sent && <p role="status" className="text-sm text-tungsten">{t('InviteMemberCard.sent', { name: sent })}</p>}
        <Button type="submit" disabled={busy || !picked} className="self-start px-5 py-3">{busy ? t('InviteMemberCard.sending') : t('InviteMemberCard.send')}</Button>
      </form>
      {waiting.length > 0 && (
        <section aria-label={t('InviteMemberCard.waitingLabel')} className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="label-caps text-tungsten">{t('InviteMemberCard.waiting')}</h3>
          <ul className="flex flex-col gap-2">
            {waiting.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2">
                  {w.invitee && <Avatar member={w.invitee} size="sm" className="size-7" />}
                  {w.invitee?.displayName ?? t('InviteMemberCard.aMember')}
                </span>
                <Button type="button" variant="ghost" className="px-3 py-1.5" aria-label={w.invitee ? t('InviteMemberCard.cancelLabel', { name: w.invitee.displayName }) : t('InviteMemberCard.cancelLabelUnknown')} onClick={async () => {
                  const r = await cancelSpaceInvite(viewer, w.id);
                  if (!r.ok) return setErrors(r.errors);
                  refresh();
                }}>{t('common:cancel')}</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Card>
  );
}

/** A Space's topics, shown on its About tab; the Space's moderators and staff can change them (up to 5). */
export function SpaceTopics({ space, canEdit }: { space: Space; canEdit: boolean }) {
  const { viewer, account } = useViewer();
  const { t } = useT('spaces');
  const queryClient = useQueryClient();
  const fieldId = useId();
  const { data: dir } = useQuery({ queryKey: ['space-directory', account.id], queryFn: () => getSpaceDirectory(viewer) });
  const topics = dir?.find((d) => d.id === space.id)?.topics ?? [];
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  if (!canEdit && topics.length === 0) return null;

  return (
    <div>
      <p className="label-caps text-tungsten">{t('SpaceTopics.title')}</p>
      {editing ? (
        <form className="mt-2 flex flex-col gap-2" onSubmit={async (e) => {
          e.preventDefault();
          const words = cleanTopics(text.split(','));
          if (words.length > TOPIC_LIMIT) return setErrors([t('SpaceTopics.tooMany', { count: TOPIC_LIMIT })]);
          const r = await saveSpaceTopics(viewer, space.id, words);
          if (!r.ok) return setErrors(r.errors);
          setErrors([]); setEditing(false);
          await queryClient.invalidateQueries({ queryKey: ['space-directory'] });
        }}>
          <label htmlFor={fieldId} className="text-xs text-muted">{t('SpaceTopics.hint', { count: TOPIC_LIMIT })}</label>
          <input id={fieldId} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} placeholder={t('SpaceTopics.placeholder')} />
          <Errors errors={errors} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="px-4 py-2">{t('SpaceTopics.save')}</Button>
            <Button type="button" variant="ghost" className="px-4 py-2" onClick={() => { setEditing(false); setErrors([]); }}>{t('common:cancel')}</Button>
          </div>
        </form>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {topics.map((topic) => <span key={topic} className="border border-line px-2 py-0.5 text-xs text-text/85">{topic}</span>)}
          {topics.length === 0 && <span className="text-muted">{t('SpaceTopics.none')}</span>}
          {canEdit && <button type="button" onClick={() => { setText(topics.join(', ')); setEditing(true); }} className="label-caps text-tungsten hover:underline">{topics.length ? t('SpaceTopics.edit') : t('SpaceTopics.add')}</button>}
        </div>
      )}
    </div>
  );
}
