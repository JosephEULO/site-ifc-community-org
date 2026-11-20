// Notifications, as private.notify and private.wants_notice wrote them on Supabase: never to yourself, never to a
// deleted account, and only when the member's settings want that kind.
import { pushForNotificationStatements } from './push.js';

const SETTING = {
  mention: 'notify_mentions', reply: 'notify_comments', answer: 'notify_comments', best_answer: 'notify_comments', film_feedback: 'notify_comments',
  event_update: 'notify_events', waitlist_spot: 'notify_events', space_post: 'notify_space_activity', message: 'notify_messages', live_now: 'notify_live',
};

export function notifyStatement(env, recipient, kind, actorId, { post = null, comment = null, space = null, reaction = null, detail = null, link = null } = {}) {
  const col = SETTING[kind];
  const wants = col ? `and coalesce((select s.${col} from account_settings s where s.profile_id = ?1), 1) = 1` : '';
  return env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, post_id, comment_id, space_id, reaction, detail, created_at, link)
    select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 where ?1 is not null and ?1 is not ?3
      and exists (select 1 from profiles p where p.id = ?1 and p.deleted_at is null) ${wants}`)
    .bind(recipient ?? null, kind, actorId ?? null, post, comment, space, reaction, detail, new Date().toISOString(), link);
}

/** private.wants: a yes/no column of account_settings, yes when the member has no settings row. */
export async function wants(env, member, setting) {
  const r = await env.DB.prepare(`select ${setting} as v from account_settings where profile_id = ?1`).bind(member).first();
  return r ? r.v === 1 : true;
}

/** A notification plus its phone or browser push (push.js), as one batch-ready list: the push must come right after the
 *  insert it reads, which this keeps together. */
export const notifyStatements = (env, ...args) => [notifyStatement(env, ...args), ...pushForNotificationStatements(env)];
