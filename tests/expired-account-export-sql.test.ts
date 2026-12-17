import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';

// LEGAL: una cuenta vencida o pausada puede descargar sus movimientos y borrarse (migración 066).
// Datos ficticios. Esquema con las migraciones reales en orden; la 066 se aplica con CRLF.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');

describe('066: exportación propia con la membresía vencida', { timeout: 120_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '66000000-0000-4000-8000-000000000001';
  const expired = '66000000-0000-4000-8000-000000000002';
  const other = '66000000-0000-4000-8000-000000000003';
  const session = '66100000-0000-4000-8000-000000000001';

  beforeAll(async () => {
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
      create schema cron; create schema net; create schema vault; create schema extensions;
      create table net.http_request_queue(id bigint); create table net._http_response(id bigint);
      create table cron.job(jobid bigint generated always as identity, active boolean default true, jobname text, schedule text, command text);
      create table cron.job_run_details(jobid bigint, status text, start_time timestamptz default clock_timestamp(), end_time timestamptz);
      create table vault.decrypted_secrets(name text, decrypted_secret text);
      create function cron.schedule(text, text, text) returns bigint language plpgsql as $$ begin insert into cron.job(jobname, schedule, command) values($1,$2,$3); return 1; end $$;
      create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $$ select 1::bigint $$;
      create function extensions.http_set_curlopt(varchar, varchar) returns boolean language sql as $$ select true $$;
      create function extensions.http_reset_curlopt() returns boolean language sql as $$ select true $$;
      create type extensions.http_header as (field varchar, value varchar);
      create type extensions.http_request as (method varchar, uri varchar, headers extensions.http_header[], content_type varchar, content varchar);
      create function extensions.http_header(varchar, varchar) returns extensions.http_header language sql as $$ select row($1,$2)::extensions.http_header $$;
      create function extensions.http(extensions.http_request) returns table(status integer) language sql as $$ select 200 $$;
      create table auth.mfa_factors(user_id uuid, factor_type text, status text);
      create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now());
      create table auth.audit_log_entries(id uuid primary key default gen_random_uuid(), payload json);
    `);
    // Un usuario existente antes de 005 queda promovido a admin.
    await db.query("insert into auth.users(id, email) values($1, 'admin@example.invalid')", [admin]);
    await db.query("insert into auth.mfa_factors values($1, 'totp', 'verified')", [admin]);
    for (const m of (await readdir(migrationUrl)).filter((f) => /^\d+.*\.sql$/.test(f)).sort()) {
      if (m === '002_enable_realtime.sql') continue;
      let sql = (await readFile(new URL(m, migrationUrl))).replace(/^﻿/, '');
      if (m === '001_initial.sql') sql = sql.replace('create extension if not exists pgcrypto;', '');
      if (/^02[12]_/.test(m)) sql = sql.replace(/^create extension[^\n]+\n/gm, '');
      await db.exec(m.startsWith('066') ? sql.replace(/\n/g, '\r\n') : sql);
    }
    for (const [i, id] of [expired, other].entries()) {
      await db.query('insert into public.invitation_codes(code, duration_days) values($1, 30)', [`PESO-E${i}-2026`]);
      await db.query('insert into auth.users(id, email, raw_user_meta_data) values($1, $2, $3)',
        [id, `e${i}@example.invalid`, JSON.stringify({ invitation_code: `PESO-E${i}-2026`, first_name: `Cliente${i}`, last_name: 'Prueba' })]);
      await db.query(`insert into public.transactions(user_id, kind, description, amount_ars, currency, occurred_on, category_id, status, source)
        select $1, 'expense', d, 1000.5, 'ARS', '2026-11-20', (select id from public.categories where user_id = $1 and name = 'Salud'), 'confirmed', 'pwa'
        from unnest($2::text[]) d`, [id, [0, 1, 2].map((n) => `Gasto ${i}-${n}`)]);
    }
  }, 120_000);
  afterAll(async () => { await db.close(); });
  beforeEach(() => setStatus('active', "now() - interval '1 day'"));

  // Solo fixture: el vencimiento está protegido por un trigger (031).
  const setStatus = (status: string, until: string) =>
    db.exec(`set session_replication_role = replica; update public.profiles set subscription_status = '${status}', subscription_until = ${until} where id = '${expired}'; set session_replication_role = origin`);

  async function as<T>(role: 'authenticated' | 'anon' | 'service_role', actor: string | null, sql: string): Promise<T[]> {
    await db.exec('begin');
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
        [actor ?? '', JSON.stringify({ sub: actor, session_id: session })]);
      await db.exec(`set local role ${role}`);
      return (await db.query<T>(sql)).rows;
    } finally { await db.exec('rollback'); }
  }
  type Row = { id: string; description: string; category: string; amount_ars: string };
  const exported = (actor: string, args = '') => as<Row>('authenticated', actor, `select * from public.export_my_transactions(${args})`);

  it.each([['vencida', 'active', "now() - interval '1 day'"], ['pausada', 'suspended', "now() + interval '9 days'"], ['vigente', 'active', "now() + interval '9 days'"]])(
    'una cuenta %s obtiene todos sus movimientos, y solo los suyos', async (_n, status, until) => {
      await setStatus(status, until);
      const rows = await exported(expired);
      expect(rows.map((r) => r.description).sort()).toEqual(['Gasto 0-0', 'Gasto 0-1', 'Gasto 0-2']);
      expect(rows[0]).toMatchObject({ category: 'Salud', amount_ars: '1000.50' });
    });

  it('pagina por id sin repetir ni saltear, y acota el tamaño de página', async () => {
    const first = await exported(expired, 'null, 2');
    const rest = await exported(expired, `'${first[1].id}', 2`);
    expect([first.length, rest.length]).toEqual([2, 1]);
    expect(new Set([...first, ...rest].map((r) => r.id)).size).toBe(3);
    expect(first[0].id < first[1].id && first[1].id < rest[0].id).toBe(true);
    expect(await exported(expired, 'null, 0')).toHaveLength(1);
    expect(await exported(expired, 'null, 999999')).toHaveLength(3);
  });

  it('el resto del acceso sigue cerrado para la cuenta vencida', async () => {
    expect(await as('authenticated', expired, 'select id from public.transactions')).toEqual([]);
    expect(await as('authenticated', expired, 'select id from public.categories')).toEqual([]);
    expect(await as('authenticated', expired, "update public.transactions set description = 'x' returning id")).toEqual([]);
    expect(await as('authenticated', expired, 'delete from public.transactions returning id')).toEqual([]);
  });

  it('rechaza a quien no tiene sesión y a los demás roles', async () => {
    await expect(as('authenticated', null, 'select * from public.export_my_transactions()')).rejects.toThrow('AUTH_REQUIRED');
    for (const role of ['anon', 'service_role'] as const) {
      await expect(as(role, expired, 'select * from public.export_my_transactions()')).rejects.toThrow(/permission denied/);
    }
  });

  it.each(['active', 'suspended'])('una cuenta sin acceso (%s) puede borrarse', async (status) => {
    await setStatus(status, "now() - interval '1 day'");
    await db.query('insert into auth.sessions(id, user_id) values($1, $2) on conflict (id) do update set created_at = now()', [session, expired]);
    expect(await as('authenticated', expired, 'select public.delete_my_account() as r')).toEqual([{ r: { deleted: true } }]);
  });
});
