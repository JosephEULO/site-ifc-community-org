// Module switches: a missing row means on, like private.module_on().
export async function moduleOn(env, id) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  return row ? row.enabled === 1 : true;
}

/**
 * Reactions on comments (migrations/0010_comment_reactions.sql). Unlike most switches a missing row means off: this
 * module starts off, and the app's MODULES_OFF_BY_DEFAULT reads it the same way.
 */
export async function commentReactionsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'comment_reactions'").first();
  return row?.enabled === 1;
}
