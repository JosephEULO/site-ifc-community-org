/** Pieces shared by the milestone 9 screens: member chips, chat reports, film players and listing posters. */
import { useState } from 'react';
import { Link } from 'react-router';
import { reportMessage, type MemberCard } from '@/core/collab';
import { REPORT_REASONS } from '@/core/moderation/reports';
import { embedFromUrl } from '@/core/richtext/embeds';
import { useViewer } from '@/core/auth/useViewer';
import type { MockStill } from '@/core/types';
import { Avatar, Button, Icon, Still } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { MediaEmbed } from '../richtext/MediaEmbed';

export function MemberChip({ member, note, size = 'sm' }: { member: MemberCard; note?: string; size?: 'sm' | 'md' }) {
  const inner = <><Avatar member={member} size={size} /><span className="min-w-0"><span className="block truncate font-medium">{member.displayName}</span>{note && <span className="block break-words text-xs text-muted">{note}</span>}</span></>;
  return member.handle ? <Link to={`/members/${member.handle}`} className="flex min-w-0 items-center gap-2 hover:text-tungsten">{inner}</Link> : <span className="flex min-w-0 items-center gap-2">{inner}</span>;
}

/** Report one chat message (Lounge or direct). Moderators see only these words. */
export function ReportMessageDialog({ target, onClose }: { target: { loungeMessageId?: string; directMessageId?: string }; onClose: () => void }) {
  const { viewer } = useViewer();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const send = useAdminMutation(() => reportMessage(viewer, { ...target, reason, note }), () => setSent(true));
  return (
    <AdminDialog title="Report this message" description="Community moderators see only this message, never the rest of the conversation. The writer isn’t told who reported it." onClose={onClose}>
      {sent ? (
        <div className="mt-5"><p role="status" className="text-sm">Thank you. A moderator will look at it.</p><div className="mt-4 flex justify-end"><Button type="button" onClick={onClose}>Done</Button></div></div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (reason) send.run(undefined); }}>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">What’s wrong?</legend>
            {REPORT_REASONS.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm"><input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />{r.label}</label>
            ))}
          </fieldset>
          <label className={labelClass}>A note for the moderators{reason === 'other' ? '' : ' (optional)'}<textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} className={inputClass} /></label>
          <Errors errors={send.errors} />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!reason || send.pending}>Send report</Button></div>
        </form>
      )}
    </AdminDialog>
  );
}

/**
 * A YouTube or Vimeo player for a film (embeds only: members never upload video). Uses the same
 * player as posts, so the claude.ai preview shows a "Play on YouTube" card where players can't run.
 */
export function FilmPlayer({ url, title }: { url: string; title: string }) {
  const embed = embedFromUrl(url);
  if (!embed || (embed.provider !== 'youtube' && embed.provider !== 'vimeo')) return <p className="p-4 text-sm text-muted">This film’s link can’t be played here.</p>;
  return <figure aria-label={`${title}, the film`} className="overflow-hidden border-b border-line bg-black"><MediaEmbed url={url} /></figure>;
}

/** The video's own thumbnail (YouTube), or a film-frame gradient, so every film card has a picture. */
export function filmStill(url: string, title: string): MockStill {
  const e = embedFromUrl(url);
  const id = e?.provider === 'youtube' ? /embed\/([A-Za-z0-9_-]{11})/.exec(e.src ?? '')?.[1] : undefined;
  return { from: '#3a2a1a', to: '#0b0b0d', angle: 160, alt: `Still from ${title}`, ...(id ? { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } : {}) };
}

const PALETTE: [string, string][] = [['#4a2c1a', '#0b0b0d'], ['#1d2f3a', '#0b0b0d'], ['#3a1d2f', '#0b0b0d'], ['#2c3a1d', '#0b0b0d'], ['#3a321d', '#0b0b0d']];
/** A placeholder poster for a casting call or job with no project picture: a steady colour per listing. */
export function listingStill(seed: string, alt: string, still?: MockStill): MockStill {
  if (still) return still;
  const n = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const [from, to] = PALETTE[n % PALETTE.length]!;
  return { from, to, angle: 135 + (n % 60), alt };
}

export function Poster({ still, icon, className = 'h-32' }: { still: MockStill; icon: 'casting' | 'jobs' | 'screening' | 'roughcuts' | 'challenges'; className?: string }) {
  return (
    <Still still={still} className={className} shade={still.src ? 30 : 0}>
      {!still.src && <span aria-hidden className="absolute inset-0 flex items-center justify-center text-tungsten/70"><Icon name={icon} className="size-10" /></span>}
    </Still>
  );
}

export const shortDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
