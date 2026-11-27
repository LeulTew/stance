import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Runs the real migrations on Postgres (PGlite) with a stub of the Supabase auth schema,
 * then acts as signed-in players to check row security and the sync and friend functions.
 */
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const C = '00000000-0000-0000-0000-00000000000c';
let db: PGlite;

const migration = (f: string) => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', f), 'utf8');

async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

async function signUp(id: string, handle: string, name: string, confirmed = true) {
  await db.query(`insert into auth.users (id, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3)`, [
    id,
    JSON.stringify({ handle, display_name: name, monogram_color: '#5CA8FF' }),
    confirmed ? new Date().toISOString() : null,
  ]);
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, email_confirmed_at timestamptz, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  await db.exec(migration('001_initial_schema.sql'));
  await db.exec(migration('002_real_users_and_sync.sql'));
  // Supabase grants table access to these roles by default and relies on row security.
  await db.exec(`
    grant usage on schema public to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to anon, authenticated;
  `);
  await signUp(A, 'abel', 'Abel');
  await signUp(B, 'bethel', 'Bethel');
  await signUp(C, 'caleb', 'Caleb');
}, 60_000);

describe('accounts', () => {
  it('creates a profile for each new auth user', async () => {
    const rows = await as(A, `select handle, display_name from profiles where id = any($1::uuid[]) order by handle`, [[A, B, C]]);
    expect(rows).toEqual([
      { handle: 'abel', display_name: 'Abel' },
      { handle: 'bethel', display_name: 'Bethel' },
      { handle: 'caleb', display_name: 'Caleb' },
    ]);
  });

  it('gives a later account with a taken handle a numbered one instead of failing', async () => {
    await signUp('00000000-0000-0000-0000-0000000000dd', 'abel', 'Copy');
    expect(await as(A, `select handle from profiles where id = $1`, ['00000000-0000-0000-0000-0000000000dd'])).toEqual([{ handle: 'abel_1' }]);
  });

  it('holds no handle until the email is confirmed', async () => {
    const id = '00000000-0000-0000-0000-0000000000ee';
    await signUp(id, 'squatter', 'S', false);
    expect(await as(null, `select handle_available('squatter') as ok`)).toEqual([{ ok: true }]);
    await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [id]);
    expect(await as(null, `select handle_available('squatter') as ok`)).toEqual([{ ok: false }]);
  });

  it('gives existing confirmed accounts without a profile one when the migration runs', async () => {
    const id = '00000000-0000-0000-0000-0000000000ff';
    await db.exec(`alter table auth.users disable trigger on_auth_user_created`);
    await signUp(id, 'oldtimer', 'Old');
    await db.exec(`alter table auth.users enable trigger on_auth_user_created`);
    expect(await as(A, `select id from profiles where id = $1`, [id])).toEqual([]);
    await db.exec(migration('002_real_users_and_sync.sql'));
    expect(await as(A, `select handle from profiles where id = $1`, [id])).toEqual([{ handle: 'oldtimer' }]);
  });

  it('does not let players create profiles directly', async () => {
    await expect(as(A, `insert into profiles (id, handle, display_name) values ($1, 'fake', 'Fake')`, [A])).rejects.toThrow(/row-level security/);
  });

  it('reports handle availability to signed-out visitors', async () => {
    expect(await as(null, `select handle_available('abel') as ok`)).toEqual([{ ok: false }]);
    expect(await as(null, `select handle_available('newname') as ok`)).toEqual([{ ok: true }]);
    expect(await as(null, `select handle_available('Bad Name') as ok`)).toEqual([{ ok: false }]);
  });

  it('hides profiles from signed-out visitors', async () => {
    expect(await as(null, `select * from profiles`)).toEqual([]);
  });
});

describe('push_stances', () => {
  const push = (uid: string, rows: unknown[], user: string | null = uid) =>
    as<{ question_id: string; choice: string | null; deleted: boolean; client_updated_at: string }>(uid, `select * from push_stances($1::jsonb, $2::uuid)`, [JSON.stringify(rows), user]);

  it('stores a pick and returns the stored row', async () => {
    const r = await push(A, [{ question_id: 'Q001', choice: 'Team Iron Man', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' }]);
    expect(r).toHaveLength(1);
    expect(r[0].choice).toBe('Team Iron Man');
  });

  it('ignores an older pick and keeps the newer one', async () => {
    const r = await push(A, [{ question_id: 'Q001', choice: 'Team Cap', deleted: false, client_updated_at: '2026-11-27T09:00:00Z' }]);
    expect(r[0].choice).toBe('Team Iron Man');
  });

  it('applies a newer pick', async () => {
    const r = await push(A, [{ question_id: 'Q001', choice: 'Team Cap', deleted: false, client_updated_at: '2026-11-27T11:00:00Z' }]);
    expect(r[0].choice).toBe('Team Cap');
  });

  it('is idempotent when the same pick is sent twice', async () => {
    const row = { question_id: 'Q002', choice: 'Slytherin', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' };
    await push(A, [row]);
    const r = await push(A, [row]);
    expect(r).toEqual([expect.objectContaining({ question_id: 'Q002', choice: 'Slytherin' })]);
  });

  it('records removals as tombstones', async () => {
    const r = await push(A, [{ question_id: 'Q002', choice: 'Slytherin', deleted: true, client_updated_at: '2026-11-27T12:00:00Z' }]);
    expect(r[0]).toMatchObject({ choice: null, deleted: true });
  });

  it('caps timestamps from the future at the server clock', async () => {
    const r = await push(A, [{ question_id: 'Q003', choice: 'x', deleted: false, client_updated_at: '2999-01-01T00:00:00Z' }]);
    expect(new Date(r[0].client_updated_at).getFullYear()).toBeLessThan(2999);
  });

  it('only ever writes to the caller’s own rows', async () => {
    await push(B, [{ question_id: 'Q001', choice: 'Team Iron Man', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' }]);
    const mine = await as(A, `select choice from stances where user_id = $1 and question_id = 'Q001'`, [A]);
    expect(mine).toEqual([{ choice: 'Team Cap' }]);
  });

  it('refuses a batch meant for another account', async () => {
    await expect(push(A, [{ question_id: 'Q010', choice: 'x', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' }], B)).rejects.toThrow(/different account/);
    expect(await as(A, `select * from stances where user_id = $1 and question_id = 'Q010'`, [A])).toEqual([]);
  });

  it('skips malformed rows and still stores the good ones', async () => {
    const r = await push(A, [
      { question_id: 'Q011', choice: 'x'.repeat(121), deleted: false, client_updated_at: '2026-11-27T10:00:00Z' },
      { question_id: 'bad id', choice: 'x', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' },
      { question_id: 'Q012', choice: '', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' },
      { question_id: 'Q013', choice: 'Marvel', deleted: false, client_updated_at: '2026-11-27T10:00:00Z' },
    ]);
    expect(r.map((x) => x.question_id)).toEqual(['Q013']);
  });

  it('tells the time', async () => {
    const [{ t }] = await as<{ t: string }>(A, `select server_now() as t`);
    expect(Math.abs(new Date(t).getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('refuses signed-out callers and direct table writes', async () => {
    await expect(as(null, `select * from push_stances('[]'::jsonb)`)).rejects.toThrow();
    await expect(as(A, `insert into stances (user_id, question_id, choice) values ($1, 'Q050', 'x')`, [A])).rejects.toThrow(/row-level security/);
    const updated = await as(A, `update stances set choice = 'hack' where user_id = $1 returning id`, [A]);
    expect(updated).toEqual([]);
  });
});

describe('friendships', () => {
  it('keeps picks private until a request is accepted', async () => {
    expect(await as(B, `select * from stances where user_id = $1`, [A])).toEqual([]);
    expect(await as(A, `select request_friend('bethel') as r`)).toEqual([{ r: 'requested' }]);
    expect(await as(B, `select * from stances where user_id = $1`, [A])).toEqual([]);
  });

  it('stops the requester from accepting their own request', async () => {
    const changed = await as(A, `update friendships set status = 'accepted' returning id`);
    expect(changed).toEqual([]);
    await expect(as(A, `insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [A, C])).rejects.toThrow();
    expect(await as(A, `select respond_friend($1, true) as r`, [B])).toEqual([{ r: 'gone' }]);
  });

  it('lets the other person accept, after which both see each other’s picks', async () => {
    expect(await as(B, `select respond_friend($1, true) as r`, [A])).toEqual([{ r: 'accepted' }]);
    const seen = await as<{ question_id: string }>(B, `select question_id from stances where user_id = $1 and not deleted order by question_id`, [A]);
    expect(seen.map((r) => r.question_id)).toEqual(['Q001', 'Q003', 'Q013']);
    expect(await as(A, `select request_friend('bethel') as r`)).toEqual([{ r: 'already_friends' }]);
  });

  it('turns crossed requests into a friendship with one row', async () => {
    expect(await as(C, `select request_friend('abel') as r`)).toEqual([{ r: 'requested' }]);
    expect(await as(A, `select request_friend('caleb') as r`)).toEqual([{ r: 'accepted' }]);
    const rows = await as(A, `select status from friendships where (requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1)`, [A, C]);
    expect(rows).toEqual([{ status: 'accepted' }]);
  });

  it('handles unknown handles and self requests', async () => {
    expect(await as(A, `select request_friend('nobody') as r`)).toEqual([{ r: 'not_found' }]);
    expect(await as(A, `select request_friend('@ABEL') as r`)).toEqual([{ r: 'self' }]);
  });

  it('hides a stranger’s friendships and picks', async () => {
    expect(await as(C, `select * from friendships where requester_id = $1 and addressee_id = $2`, [A, B])).toEqual([]);
    expect(await as(C, `select * from stances where user_id = $1`, [B])).toEqual([]);
  });

  it('removing a friend ends access both ways, and both see the change', async () => {
    expect(await as(B, `select remove_friend($1) as r`, [A])).toEqual([{ r: 'removed' }]);
    expect(await as(B, `select * from stances where user_id = $1`, [A])).toEqual([]);
    expect(await as(A, `select * from stances where user_id = $1`, [B])).toEqual([]);
    expect(await as(A, `select status from friendships where requester_id = $1 or addressee_id = $1`, [B])).toEqual([{ status: 'removed' }]);
  });

  it('either side can ask again after a removal', async () => {
    expect(await as(B, `select request_friend('abel') as r`)).toEqual([{ r: 'requested' }]);
    expect(await as(A, `select respond_friend($1, true) as r`, [B])).toEqual([{ r: 'accepted' }]);
    expect(await as(B, `select remove_friend($1) as r`, [A])).toEqual([{ r: 'removed' }]);
  });

  it('declining keeps the row as declined and hides picks', async () => {
    await as(B, `select request_friend('caleb')`);
    expect(await as(C, `select respond_friend($1, false) as r`, [B])).toEqual([{ r: 'declined' }]);
    expect(await as(B, `select status from friendships where addressee_id = $1 and requester_id = $2`, [C, B])).toEqual([{ status: 'declined' }]);
    expect(await as(B, `select * from stances where user_id = $1`, [C])).toEqual([]);
  });

  it('a declined person cannot ask again for a week, but the decliner can', async () => {
    expect(await as(B, `select request_friend('caleb') as r`)).toEqual([{ r: 'requested' }]); // silently ignored
    expect(await as(B, `select status from friendships where requester_id = $1 and addressee_id = $2`, [B, C])).toEqual([{ status: 'declined' }]);
    expect(await as(C, `select request_friend('bethel') as r`)).toEqual([{ r: 'requested' }]);
    expect(await as(B, `select respond_friend($1, false) as r`, [C])).toEqual([{ r: 'declined' }]);
  });

  it('players cannot delete or edit friendships directly', async () => {
    expect(await as(A, `delete from friendships returning id`)).toEqual([]);
    expect(await as(A, `update friendships set status = 'accepted' returning id`)).toEqual([]);
  });
});

describe('custom questions', () => {
  it('only friends see a player’s questions', async () => {
    await as(A, `insert into custom_questions (id, creator_id, category, heat_level, question, options) values ('CTEST', $1, 'Custom', 'Debate', 'Tea or coffee', '["Tea","Coffee"]')`, [A]);
    await expect(as(A, `insert into custom_questions (id, creator_id, category, heat_level, question, options) values ('CBAD1', $1, 'Custom', 'Debate', 'Too few sides', '["Only"]')`, [A])).rejects.toThrow(/options_shape/);
    await expect(as(A, `insert into custom_questions (id, creator_id, category, heat_level, question, options) values ('Q001', $1, 'Custom', 'Debate', 'Fake built-in', '["A","B"]')`, [A])).rejects.toThrow(/options_shape/);
    expect(await as(C, `select id from custom_questions`)).toEqual([{ id: 'CTEST' }]); // friends
    expect(await as(B, `select id from custom_questions`)).toEqual([]); // removed above
  });
});
