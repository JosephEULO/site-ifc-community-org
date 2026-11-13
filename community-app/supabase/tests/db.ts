/**
 * Helpers for the database access-rule tests. Each test gets one connection inside a transaction
 * that is rolled back at the end, so tests never see each other's data.
 * Fixtures are made as the database owner (like a server job), then `as()` switches to the
 * signed-out visitor or to a signed-in member, exactly as Supabase does for API requests.
 */
import pg from 'pg';

export const DATABASE_URL = process.env.DATABASE_URL ?? '';
export const TEST_DB = process.env.TEST_DB ?? 'ifc_test';

let pool: pg.Pool | null = null;
export function getPool(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: `${DATABASE_URL}/${TEST_DB}`, max: 4 });
  return pool;
}

export async function closePool() {
  await pool?.end();
  pool = null;
}

export type Db = pg.PoolClient & {
  /** Switch to a signed-in member (their auth user id) or, with null, a signed-out visitor. */
  as(userId: string | null): Promise<void>;
  /** Back to the database owner, for setting up fixtures. */
  asOwner(): Promise<void>;
  /** The server's service role, as the Edge Functions call the database. */
  asService(): Promise<void>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T>;
  rows<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** The error message a statement fails with (inside a savepoint, so the test can go on). */
  fails(sql: string, params?: unknown[]): Promise<string>;
};

/** Runs a test body in a transaction that is always rolled back. */
export async function withDb(body: (db: Db) => Promise<void>) {
  const client = (await getPool().connect()) as Db;
  client.as = async (userId) => {
    await client.query('reset role');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' })]);
    await client.query(userId ? 'set local role authenticated' : 'set local role anon');
  };
  client.asOwner = async () => {
    await client.query('reset role');
    await client.query("select set_config('request.jwt.claims', '{}', true)");
  };
  client.asService = async () => {
    await client.query('reset role');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'service_role' })]);
    await client.query('set local role service_role');
  };
  client.one = async (sql, params) => {
    const r = await client.query(sql, params);
    if (r.rows.length !== 1) throw new Error(`Expected one row, got ${r.rows.length}: ${sql}`);
    return r.rows[0];
  };
  client.rows = async (sql, params) => (await client.query(sql, params)).rows;
  client.fails = async (sql, params) => {
    await client.query('savepoint try_it');
    try {
      await client.query(sql, params);
    } catch (e) {
      await client.query('rollback to savepoint try_it');
      return (e as Error).message;
    }
    await client.query('release savepoint try_it');
    throw new Error(`Expected this to fail, but it worked: ${sql}`);
  };
  try {
    await client.query('begin');
    await body(client);
  } finally {
    await client.query('rollback').catch(() => {});
    client.release();
  }
}

export interface Person { id: string; handle: string }

/** A new account, made the way sign-up makes it (the trigger adds the profile and the Lounge). */
export async function person(db: Db, displayName: string, opts: { role?: 'member' | 'moderator' | 'super_admin'; tier?: string } = {}): Promise<Person> {
  await db.asOwner();
  const user = await db.one<{ id: string }>(
    'insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id',
    [`${displayName.toLowerCase().replace(/[^a-z]/g, '')}.${Math.random().toString(36).slice(2, 8)}@example.test`, { display_name: displayName }],
  );
  if (opts.role || opts.tier) {
    await db.query('update public.profiles set platform_role = coalesce($2, platform_role), tier = coalesce($3::public.tier_id, tier) where id = $1', [user.id, opts.role ?? null, opts.tier ?? null]);
  }
  const p = await db.one<{ handle: string }>('select handle::text from public.profiles where id = $1', [user.id]);
  return { id: user.id, handle: p.handle };
}

export async function spaceId(db: Db, kind: 'lounge' | 'lab'): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>('select id from public.spaces where kind = $1', [kind])).id;
}

export async function makeSpace(db: Db, slug: string, visibility: 'public' | 'members' | 'private'): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>("insert into public.spaces (slug, name, visibility) values ($1, $2, $3) returning id", [slug, slug, visibility])).id;
}

/** A post written directly as its author would, with the visibility the rules require. */
export async function post(db: Db, author: Person, body: string, opts: { spaceId?: string; visibility?: 'public' | 'members' | 'space' } = {}): Promise<string> {
  await db.asOwner();
  return (await db.one<{ id: string }>(
    'insert into public.posts (author_id, space_id, visibility, body) values ($1, $2, $3, $4) returning id',
    [author.id, opts.spaceId ?? null, opts.visibility ?? (opts.spaceId ? 'space' : 'public'), body],
  )).id;
}

/**
 * Make someone a Lab member the only way there is: they apply, and a Super Admin approves.
 * Returns the application id. Leaves the connection as the database owner.
 */
export async function labMember(db: Db, who: Person, admin?: Person): Promise<string> {
  const approver = admin ?? await person(db, 'Lab Approver', { role: 'super_admin' });
  await db.as(who.id);
  const app = await db.one<{ id: string }>('select (public.submit_lab_application($1)).id', [goodAnswers]);
  await db.as(approver.id);
  await db.query("select public.review_lab_application($1, 'approve')", [app.id]);
  await db.asOwner();
  return app.id;
}

/** The error a write into the Lab's member list meets: row-level security, or the Lab guard before it. */
export const LAB_DOOR_SHUT = /row-level security|approval of a Lab application adds someone/;

export const goodAnswers = {
  background: 'I have directed three short films with friends and edited a local band video last spring.',
  goals: 'Finish a five minute short for a Lab challenge and learn to light a night exterior on a budget.',
  workLink: '',
  feedback: 'I like notes that are specific and kind, and I try to give them the same way in return.',
  interests: ['Workshops'],
  agreement: true,
};
