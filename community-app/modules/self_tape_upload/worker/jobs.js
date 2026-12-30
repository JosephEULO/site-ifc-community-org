// Self-tape uploads' daily job (self_tape_upload; CAST-001), run by the data service's daily cron (senders.js kit-jobs-daily).
// It runs whatever the switch says: removing the videos on time is a promise to the people who sent them, and switching the
// feature off keeps the data but must not keep it longer. A tape's video is removed, and its row marked removed, when
//   * its call closed KEEP_DAYS days ago or more (the call's closed_at, else its closing day apply_by),
//   * its application was withdrawn (removed_why withdrawn),
//   * its application, its call or the applicant's account is gone (gone).
// At most RUN_MAX tapes a run; the rest wait for the next day. Counts only in the answer.
import { nowIso } from '../../../cloudflare/data/src/public.js';

export const KEEP_DAYS = 90;
export const RUN_MAX = 200;
const noTable = (e) => /no such table/i.test(String(e?.message ?? e));

/** The day KEEP_DAYS before `at`, as YYYY-MM-DD, and the same moment as an ISO time. */
export function cutoff(at = new Date(), days = KEEP_DAYS) {
  const t = new Date(at.getTime() - days * 86400e3);
  return { day: t.toISOString().slice(0, 10), iso: t.toISOString() };
}

export async function sweepTapes(env, at = new Date()) {
  const { day, iso } = cutoff(at);
  let rows;
  try {
    rows = (await env.DB.prepare(`select t.application_id, t.object_key,
        case
          when a.id is null or c.id is null or p.id is null or p.deleted_at is not null then 'gone'
          when a.status = 'withdrawn' then 'withdrawn'
          else 'kept_90_days' end as why
      from self_tapes t
        left join applications a on a.id = t.application_id
        left join casting_calls c on c.id = t.call_id
        left join profiles p on p.id = t.profile_id
      where t.removed_at is null and (
        a.id is null or c.id is null or p.id is null or p.deleted_at is not null or a.status = 'withdrawn'
        or (c.closed_at is not null and c.closed_at <= ?1)
        or (c.closed_at is null and c.apply_by is not null and c.apply_by < ?2))
      limit ?3`).bind(iso, day, RUN_MAX).all()).results;
  } catch (e) { if (noTable(e)) return { removed: 0, ready: false }; throw e; }
  if (!rows.length) return { removed: 0 };
  if (!env.MEDIA) return { removed: 0, waiting: rows.length, ready: false };
  const keys = rows.map((r) => r.object_key).filter(Boolean);
  for (let i = 0; i < keys.length; i += 100) await env.MEDIA.delete(keys.slice(i, i + 100));
  const now = nowIso();
  await env.DB.batch(rows.map((r) => env.DB.prepare('update self_tapes set removed_at = ?2, removed_why = ?3, object_key = null where application_id = ?1').bind(r.application_id, now, r.why)));
  // Old play links go too.
  await env.DB.prepare('delete from self_tape_plays where expires_at < ?1').bind(now).run();
  const by = {};
  for (const r of rows) by[r.why] = (by[r.why] ?? 0) + 1;
  return { removed: rows.length, ...by };
}

export const jobs = { daily: (env, at) => sweepTapes(env, at) };
