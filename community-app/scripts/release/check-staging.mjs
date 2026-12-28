#!/usr/bin/env node
// Staging isolation check, run by cf-build.sh before every staging step (and by test/staging-config.test.mjs).
// Reads the committed wrangler.jsonc files and refuses a staging config that could touch production or send anything.
// Prints the problems (no values from secrets: there are none in these files) and exits 1 if there is any.
//
//   node scripts/release/check-staging.mjs            the check
//   node scripts/release/check-staging.mjs --allow-placeholder   the same, without requiring the real staging D1 id
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseJsonc } from '../../cloudflare/data/test/jsonc.mjs';

const read = (rel) => parseJsonc(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

// Everything production owns. Staging must name none of them.
export const PRODUCTION_NAMES = Object.freeze([
  'ifc-data-prod', 'ifc-media-prod', 'ifc-community-prod', 'ifc-community-prod-pages',
  'ifc-community-staging', // the pre-cutover member data (frozen, backed up nightly): not a test database
  'ifc-front-site', // the front site's live database, read by production
  'ifc-media-backup', 'ifc-db-backups',
  'api.theindiefilmcollective.org', 'media.theindiefilmcollective.org', 'community.theindiefilmcollective.org',
  'superadmin.theindiefilmcollective.org',
]);
export const STAGING = Object.freeze({
  data: 'ifc-data-staging', media: 'ifc-media-staging', db: 'ifc-community-staging-demo', bucket: 'ifc-media-staging',
  site: 'https://staging.theindiefilmcollective.org',
});
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';

/** The staging configs as wrangler resolves them: data env.staging, and the media Worker's top level. */
export function stagingConfigs(data = read('../../cloudflare/data/wrangler.jsonc'), media = read('../../cloudflare/media/wrangler.jsonc')) {
  const { env: _env, ...mediaTop } = media;
  return { data: data.env.staging, media: mediaTop };
}

/** Problems with the staging configs, as plain sentences; [] when staging is safe to deploy. */
export function stagingProblems({ data, media } = stagingConfigs(), { allowPlaceholder = false } = {}) {
  const out = [];
  const text = (o) => JSON.stringify(o);
  // Every string value (and key) in a config, however deeply nested.
  const stringsIn = (o) => (typeof o === 'string' ? [o]
    : o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [...(Array.isArray(o) ? [] : [k]), ...stringsIn(v)])
      : []);
  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [which, cfg] of [['data', data], ['media', media]]) {
    // A whole name, not a part of one: ifc-community-staging-demo is not ifc-community-staging.
    const strings = stringsIn(cfg);
    for (const name of PRODUCTION_NAMES) {
      const re = new RegExp(`(^|[^a-z0-9-])${escapeRegExp(name)}($|[^a-z0-9-])`, 'i');
      if (strings.some((s) => re.test(s))) out.push(`${which}: staging names ${name}, which belongs to production`);
    }
  }
  if (data?.name !== STAGING.data) out.push(`data: the Worker must be ${STAGING.data}`);
  if (media?.name !== STAGING.media) out.push(`media: the Worker must be ${STAGING.media}`);
  const dbs = data?.d1_databases ?? [];
  if (dbs.length !== 1 || dbs[0].binding !== 'DB' || dbs[0].database_name !== STAGING.db) out.push(`data: the only D1 must be DB = ${STAGING.db}`);
  if (!allowPlaceholder && dbs[0]?.database_id === PLACEHOLDER) out.push(`data: ${STAGING.db} database_id is still the placeholder; create the database and paste its id`);
  const buckets = (b) => (b ?? []).map((x) => x.bucket_name);
  if (text(buckets(data?.r2_buckets)) !== text([STAGING.bucket])) out.push(`data: the only bucket must be ${STAGING.bucket}`);
  if (text(buckets(media?.r2_buckets)) !== text([STAGING.bucket])) out.push(`media: the only bucket must be ${STAGING.bucket}`);
  if (text((media?.services ?? []).map((s) => s.service)) !== text([STAGING.data])) out.push(`media: its data service must be ${STAGING.data}`);
  if (String(data?.vars?.OUTBOUND ?? '').toLowerCase() !== 'off') out.push('data: OUTBOUND must be "off" (staging sends nothing)');
  if (data?.send_email) out.push('data: staging must have no send_email binding');
  if ((data?.triggers?.crons ?? []).length) out.push('data: staging must have no crons');
  for (const [key, value] of [['ALLOWED_ORIGINS', data?.vars?.ALLOWED_ORIGINS], ['APP_ORIGIN', data?.vars?.APP_ORIGIN],
    ['PASSKEY_ORIGINS', data?.vars?.PASSKEY_ORIGINS], ['media APP_ORIGINS', media?.vars?.APP_ORIGINS]]) {
    if (value !== STAGING.site) out.push(`${key} must be exactly ${STAGING.site}`);
  }
  if (String(data?.vars?.MAINTENANCE_MODE ?? '').toLowerCase() === 'on') out.push('data: MAINTENANCE_MODE is on; staging takes writes');
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = stagingProblems(stagingConfigs(), { allowPlaceholder: process.argv.includes('--allow-placeholder') });
  if (problems.length) {
    console.error(`staging is not safe to deploy:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('staging config: isolated from production, sends nothing, trusts only the staging site');
}
