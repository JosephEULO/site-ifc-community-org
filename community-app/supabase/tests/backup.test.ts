/**
 * The backup really restores (Joey, 2026-11-12): back up a database with members, posts, a Lab
 * application and audit history, restore it into an empty one, and check everything came back,
 * sign-in accounts included.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { DATABASE_URL, goodAnswers } from './db';

const root = join(import.meta.dirname, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ifc-backup-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function sql<T = Record<string, unknown>>(db: string, text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: `${DATABASE_URL}/${db}` });
  await c.connect();
  try { return (await c.query(text, params)).rows; } finally { await c.end(); }
}

describe('nightly backup and restore', () => {
  it('restores members, sign-ins, posts, Lab applications and the audit log into an empty project', async () => {
    execFileSync(join(root, 'supabase/tests/apply.sh'), ['ifc_backup_src'], { env: process.env, stdio: 'pipe' });
    const [user] = await sql<{ id: string }>('ifc_backup_src', "insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'maya@example.test', '{\"display_name\":\"Maya Okafor\"}') returning id");
    await sql('ifc_backup_src', "insert into public.posts (author_id, visibility, body) values ($1, 'public', 'Night exterior test.')", [user!.id]);
    await sql('ifc_backup_src', 'insert into public.lab_applications (profile_id, answers) values ($1, $2)', [user!.id, goodAnswers]);
    await sql('ifc_backup_src', "insert into public.audit_log (actor_id, area, summary) values ($1, 'member', 'Made Maya Okafor a moderator')", [user!.id]);

    execFileSync(join(root, 'scripts/backup/backup.sh'), [], {
      env: { ...process.env, SOURCE_DB_URL: `${DATABASE_URL}/ifc_backup_src`, BACKUP_DIR: dir }, stdio: 'pipe',
    });
    const [folder] = readdirSync(dir).filter((f) => f.startsWith('ifc-'));
    expect(readdirSync(join(dir, folder!)).sort()).toEqual(['COUNTS', 'SHA256SUMS', 'data.sql.gz', 'schema.sql.gz']);

    // A fresh project: Supabase's own schemas only (here, the test stand-in), none of our tables.
    execFileSync('psql', [`${DATABASE_URL}/postgres`, '-qc', 'drop database if exists ifc_backup_dst with (force)', '-c', 'create database ifc_backup_dst'], { stdio: 'pipe' });
    execFileSync('psql', [`${DATABASE_URL}/ifc_backup_dst`, '-q', '-v', 'ON_ERROR_STOP=1', '-f', join(root, 'supabase/tests/auth-shim.sql')], { stdio: 'pipe' });
    execFileSync(join(root, 'scripts/backup/restore.sh'), [join(dir, folder!)], { env: { ...process.env, TARGET_DB_URL: `${DATABASE_URL}/ifc_backup_dst` }, stdio: 'pipe' });

    const [account] = await sql<{ email: string }>('ifc_backup_dst', 'select email from auth.users where id = $1', [user!.id]);
    expect(account?.email).toBe('maya@example.test');
    const [profile] = await sql<{ handle: string }>('ifc_backup_dst', 'select handle::text from public.profiles where id = $1', [user!.id]);
    expect(profile?.handle).toBe('mayaokafor');
    expect(await sql('ifc_backup_dst', "select 1 from public.space_members m join public.spaces s on s.id = m.space_id where s.kind = 'lounge' and m.profile_id = $1", [user!.id])).toHaveLength(1);
    expect((await sql<{ body: string }>('ifc_backup_dst', 'select body from public.posts'))[0]?.body).toBe('Night exterior test.');
    expect(await sql('ifc_backup_dst', "select 1 from public.lab_applications where status = 'pending'")).toHaveLength(1);
    expect((await sql<{ n: number }>('ifc_backup_dst', 'select count(*)::int as n from public.roles'))[0]?.n).toBeGreaterThan(40);
    // New rows keep numbering after the restored ones.
    await sql('ifc_backup_dst', "insert into public.audit_log (area, summary) values ('module', 'After restore')");
    expect((await sql('ifc_backup_dst', 'select id from public.audit_log order by id')).length).toBe(2);
    // Triggers are back on: a new sign-up still gets a profile and the Lounge.
    await sql('ifc_backup_dst', "insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'luis@example.test', '{\"display_name\":\"Luis Ferreira\"}')");
    expect(await sql('ifc_backup_dst', "select 1 from public.profiles where handle = 'luisferreira'")).toHaveLength(1);
  });

  it('refuses to restore over a database that already has our tables', () => {
    const [folder] = readdirSync(dir).filter((f) => f.startsWith('ifc-'));
    expect(() => execFileSync(join(root, 'scripts/backup/restore.sh'), [join(dir, folder!)], {
      env: { ...process.env, TARGET_DB_URL: `${DATABASE_URL}/ifc_backup_dst` }, stdio: 'pipe',
    })).toThrow();
  });
});
