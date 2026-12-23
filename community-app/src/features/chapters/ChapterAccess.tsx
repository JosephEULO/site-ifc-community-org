/**
 * A chapter's area and invites (Joey, Nov 20: "Only filmmakers from that chapter area can participate", "Others a
 * visit", "Unless invited"). The Super Admin edits the places a chapter covers and can keep a member out; the Super
 * Admin and the chapter's coordinators invite members from elsewhere and take invites back, here, on the chapter's
 * page, and from a member's profile. Every change is logged with who and when (the data Worker checks and logs it too).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getMembers, isModuleOn, listAllMembers } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  areaLabel, addChapterArea, canInviteToChapter, canManageChapters, listChapterAccess, listChapters, removeChapterArea, setChapterAccess,
  type Chapter,
} from '@/core/chapters';
import { fmtDate, useT } from '@/core/i18n';
import { COUNTRIES, countryName } from '@/core/location';
import type { WriteResult } from '@/core/profile/schema';
import { Button } from '@/design-system';
import { useChaptersKey } from './useChaptersKey';

const input = 'w-full border border-line bg-surface-2 px-3 py-2.5 text-sm normal-case tracking-normal text-text focus:border-tungsten focus:outline-none not-[select]:[unicode-bidi:plaintext]';
const label = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
const summary = 'cursor-pointer text-xs font-semibold uppercase tracking-[0.14em] text-muted hover:text-text';

function Problems({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>;
}

/** The places a chapter covers (the Super Admin). */
export function ChapterAreas({ chapter, onChanged }: { chapter: Chapter; onChanged: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const [draft, setDraft] = useState({ countryCode: '', region: '', city: '' });
  const [errors, setErrors] = useState<string[]>([]);
  if (!canManageChapters(viewer)) return null;
  const run = async (action: () => Promise<WriteResult<unknown>>, clear = false) => {
    setErrors([]);
    const r = await action();
    if (!r.ok) setErrors(r.errors); else { if (clear) setDraft({ countryCode: draft.countryCode, region: '', city: '' }); onChanged(); }
  };
  return (
    <details>
      <summary className={summary}>{t('Access.areas', { count: chapter.areas.length })}</summary>
      <p className="mt-2 text-xs text-muted">{t('Access.areasHint')}</p>
      {chapter.areas.length === 0 ? <p className="mt-2 text-sm text-muted">{t('Access.noAreas')}</p> : (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label={t('Access.areasOf', { name: chapter.name })}>
          {chapter.areas.map((a) => (
            <li key={a.id} className="flex max-w-full items-center gap-2 border border-line px-2 py-1 text-sm">
              <span className="min-w-0 break-words">{[a.city, a.region, countryName(a.countryCode)].filter(Boolean).join(', ')}</span>
              <button type="button" className="text-xs text-muted hover:text-text" aria-label={t('Access.removeArea', { place: areaLabel(a) })}
                onClick={() => void run(() => removeChapterArea(viewer, chapter.id, a.id))}>{t('Access.remove')}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className={label}>{t('Access.country')}
          <select className={input} value={draft.countryCode} onChange={(e) => setDraft({ ...draft, countryCode: e.target.value })}>
            <option value="">{t('Access.pickCountry')}</option>
            {COUNTRIES.map(([code]) => <option key={code} value={code}>{countryName(code)}</option>)}
          </select>
        </label>
        <label className={label}>{t('Access.region')}
          <input className={input} value={draft.region} maxLength={80} onChange={(e) => setDraft({ ...draft, region: e.target.value })} />
        </label>
        <label className={label}>{t('Access.city')}
          <input className={input} value={draft.city} maxLength={80} onChange={(e) => setDraft({ ...draft, city: e.target.value })} />
        </label>
        <Button type="button" variant="secondary" className="self-start px-3 py-2 sm:self-auto" disabled={!draft.countryCode}
          onClick={() => void run(() => addChapterArea(viewer, chapter.id, draft), true)}>{t('Access.addArea')}</Button>
      </div>
      <Problems errors={errors} />
    </details>
  );
}

/** Invites (and the Super Admin's holds) on one chapter: the Super Admin and its coordinators. */
export function ChapterInvites({ chapter, onChanged }: { chapter: Chapter; onChanged?: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const can = canInviteToChapter(viewer, chapter, isModuleOn('chapters'));
  const admin = canManageChapters(viewer);
  const { data: rows = [] } = useQuery({ queryKey: ['chapters', 'access', chapter.id, ...key], queryFn: () => listChapterAccess(viewer, chapter.id), enabled: can });
  // The Super Admin picks from everyone; a coordinator from the member directory.
  const { data: everyone } = useQuery({
    queryKey: admin ? ['admin-all-members'] : ['chapters', 'invite-choices', ...key],
    queryFn: () => (admin ? listAllMembers(viewer) : getMembers({}, viewer)), enabled: can,
  });
  const members = everyone ?? [];
  const [pick, setPick] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  if (!can) return null;
  const byId = new Map(members.map((m) => [m.id, m]));
  const nameOf = (id: string | null) => (id && byId.get(id)?.displayName) || t('Access.someone');
  const run = async (action: () => Promise<WriteResult<true>>) => {
    setErrors([]);
    const r = await action();
    if (!r.ok) setErrors(r.errors); else setPick('');
    void qc.invalidateQueries({ queryKey: ['chapters'] });
    onChanged?.();
  };
  const listed = new Set(rows.map((r) => r.profileId));
  const choices = members.filter((m) => !m.isAi && !listed.has(m.id) && !chapter.coordinatorIds.includes(m.id))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  return (
    <details>
      <summary className={summary}>{t('Access.invites', { count: rows.filter((r) => r.allowed).length })}</summary>
      <p className="mt-2 text-xs text-muted">{t('Access.invitesHint')}</p>
      {rows.length > 0 && (
        <ul className="mt-2 flex flex-col gap-2" aria-label={t('Access.invitesOf', { name: chapter.name })}>
          {rows.map((r) => (
            <li key={r.profileId} className="flex flex-wrap items-center gap-2 border border-line px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium">{nameOf(r.profileId)}</span>{' · '}
                <span className="text-muted">{t(r.allowed ? 'Access.invitedBy' : 'Access.keptOutBy', { name: nameOf(r.setBy), date: fmtDate(r.setAt) })}</span>
              </span>
              {(admin || r.allowed) && (
                <Button type="button" variant="ghost" className="px-2 py-1 text-xs"
                  aria-label={t(r.allowed ? 'Access.revokeLabel' : 'Access.liftLabel', { name: nameOf(r.profileId) })}
                  onClick={() => void run(() => setChapterAccess(viewer, chapter.id, r.profileId, null))}>{t(r.allowed ? 'Access.revoke' : 'Access.lift')}</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className={`${label} w-full min-w-0 sm:flex-1`}>{t('Access.inviteSomeone')}
          <select className={input} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{t('Access.pickMember')}</option>
            {choices.map((m) => <option key={m.id} value={m.id}>{m.displayName}{m.location ? ` · ${m.location}` : ''}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" className="px-3 py-2" disabled={!pick} onClick={() => void run(() => setChapterAccess(viewer, chapter.id, pick, true))}>{t('Access.invite')}</Button>
          {admin && <Button type="button" variant="ghost" className="px-3 py-2" disabled={!pick} onClick={() => void run(() => setChapterAccess(viewer, chapter.id, pick, false))}>{t('Access.keepOut')}</Button>}
        </div>
      </div>
      <Problems errors={errors} />
    </details>
  );
}

/** On a member's profile: invite them to a chapter you coordinate (or any, as the Super Admin), or take an invite back. */
export function ProfileChapterInvite({ memberId, memberName }: { memberId: string; memberName: string }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const on = isModuleOn('chapters');
  const { data: chapters = [] } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled: Boolean(viewer.member) });
  const mine = chapters.filter((c) => canInviteToChapter(viewer, c, on) && !c.coordinatorIds.includes(memberId));
  const [chapterId, setChapterId] = useState('');
  const chosen = mine.find((c) => c.id === chapterId) ?? null;
  const { data: rows = [] } = useQuery({
    queryKey: ['chapters', 'access', chosen?.id ?? '', ...key], queryFn: () => listChapterAccess(viewer, chosen!.id), enabled: Boolean(chosen),
  });
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  if (!viewer.member || memberId === viewer.member.id || mine.length === 0) return null;
  const current = rows.find((r) => r.profileId === memberId);
  const run = async (allowed: boolean | null) => {
    if (!chosen) return;
    setErrors([]);
    setNote('');
    const r = await setChapterAccess(viewer, chosen.id, memberId, allowed);
    if (!r.ok) setErrors(r.errors);
    else setNote(t(allowed ? 'Access.invitedNote' : 'Access.revokedNote', { name: memberName, chapter: chosen.name }));
    void qc.invalidateQueries({ queryKey: ['chapters'] });
  };
  return (
    <section aria-labelledby="profile-chapter-invite" className="flex flex-col gap-2 border border-line p-4">
      <h2 id="profile-chapter-invite" className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{t('Access.profileTitle')}</h2>
      <p className="text-xs text-muted">{t('Access.profileHint', { name: memberName })}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className={`${label} w-full min-w-0 sm:flex-1`}>{t('Access.chapter')}
          <select className={input} value={chapterId} onChange={(e) => { setChapterId(e.target.value); setNote(''); setErrors([]); }}>
            <option value="">{t('Access.pickChapter')}</option>
            {mine.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {chosen && (current?.allowed
          ? <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => void run(null)}>{t('Access.revoke')}</Button>
          : current?.allowed === false ? <span className="text-xs text-muted">{t('Access.heldOut')}</span>
          : <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => void run(true)}>{t('Access.invite')}</Button>)}
      </div>
      {note && <p role="status" className="text-sm">{note}</p>}
      <Problems errors={errors} />
    </section>
  );
}
