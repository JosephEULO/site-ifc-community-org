// Module switches: a missing row means on, like private.module_on().
export async function moduleOn(env, id) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first();
  return row ? row.enabled === 1 : true;
}
