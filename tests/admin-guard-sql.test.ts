import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';

// Menores de SEC-18 (migración 060): último admin bajo bloqueo y registro de admin conservado 1 año.
// Emula los privilegios por defecto de Supabase. Migraciones reales 001–060. Datos ficticios.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');

describe('SEC-18: último admin y conservación del registro (migración 060)', { timeout: 120_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '60000000-0000-4000-8000-000000000001';
  const clientA = '60000000-0000-4000-8000-000000000002';
  const clientB = '60000000-0000-4000-8000-000000000003';

  beforeAll(async () => {
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      -- Privilegios por defecto de Supabase sobre lo que se crea en public.
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    `);
    await db.query("insert into auth.users(id, email) values($1, 'admin@example.invalid')", [admin]);
    const migrations = (await readdir(migrationUrl)).filter((m) => /^\d+.*\.sql$/.test(m)).sort();
    for (const m of migrations.filter((m) => m < '021')) {
      if (m === '002_enable_realtime.sql') continue;
      let sql = await readFile(new URL(m, migrationUrl));
      if (m === '001_initial.sql') sql = sql.replace('create extension if not exists pgcrypto;', '');
      await db.exec(sql.replace(/^﻿/, ''));
    }
    // 002 (realtime) no corre en PGlite: se crea la publicación equivalente.
    await db.exec('create publication supabase_realtime for table public.transactions, public.budgets, public.whatsapp_links, public.app_settings');
    await db.exec(`
      create schema cron; create schema net; create schema vault;
      create table net.http_request_queue(id bigint); create table net._http_response(id bigint);
      create table cron.job(jobname text, schedule text, command text);
      create table vault.decrypted_secrets(name text, decrypted_secret text);
      create function cron.schedule(text, text, text) returns bigint language plpgsql as $$ begin insert into cron.job values($1,$2,$3); return 1; end $$;
      create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $$ select 1::bigint $$;
      create schema if not exists extensions;
      create function extensions.http_set_curlopt(varchar, varchar) returns boolean language sql as $$ select true $$;
      create function extensions.http_reset_curlopt() returns boolean language sql as $$ select true $$;
      create type extensions.http_header as (field varchar, value varchar);
      create type extensions.http_request as (method varchar, uri varchar, headers extensions.http_header[], content_type varchar, content varchar);
      create function extensions.http_header(varchar, varchar) returns extensions.http_header language sql as $$ select row($1,$2)::extensions.http_header $$;
      create function extensions.http(extensions.http_request) returns table(status integer) language sql as $$ select 200 $$;
    `);
    for (const m of migrations.filter((m) => m >= '021' && m < '061')) {
      let sql = await readFile(new URL(m, migrationUrl));
      if (m === '021_whatsapp_queue_recovery.sql' || m === '022_whatsapp_recovery_private_transport.sql') {
        sql = sql.replace(/^create extension[^\n]+\n/gm, '');
      }
      if (m === '027_whatsapp_observability.sql') {
        await db.exec(`alter table cron.job add column if not exists jobid bigint generated always as identity, add column if not exists active boolean default true;
          create table if not exists cron.job_run_details(jobid bigint, status text, start_time timestamptz default clock_timestamp(), end_time timestamptz);`);
      }
      if (m === '052_admin_requires_mfa.sql') {
        await db.exec('create table auth.mfa_factors(user_id uuid, factor_type text, status text)');
        await db.query("insert into auth.mfa_factors values($1, 'totp', 'verified')", [admin]);
      }
      if (m === '057_account_deletion.sql') {
        await db.exec(`create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now());
          create table auth.audit_log_entries(instance_id uuid, id uuid primary key default gen_random_uuid(), payload json, created_at timestamptz default now(), ip_address varchar(64) not null default '');`);
      }
      await db.exec(sql);
    }
    for (const [i, id] of [clientA, clientB].entries()) {
      await db.query('insert into public.invitation_codes(code, duration_days) values($1, 30)', [`PESO-E${i}-2026`]);
      await db.query('insert into auth.users(id, email, raw_user_meta_data) values($1, $2, $3)',
        [id, `e${i}@example.invalid`, JSON.stringify({ invitation_code: `PESO-E${i}-2026`, first_name: `Cliente${i}`, last_name: 'Prueba' })]);
    }
  }, 120_000);

  afterAll(async () => { await db.close(); });
  beforeEach(async () => { await db.exec('begin'); });
  afterEach(async () => { await db.exec('rollback'); });

  async function as(role: 'authenticated' | 'anon', actor: string | null, sql: string, args: unknown[] = []) {
    await db.exec('savepoint caller');
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.aal', 'aal2', true), set_config('request.jwt.claims', $2, true)",
        [actor ?? '', JSON.stringify({ sub: actor, aal: 'aal2' })]);
      await db.exec(`set local role ${role}`);
      const result = await db.query<Record<string, unknown>>(sql, args);
      await db.exec('reset role; release savepoint caller');
      return { rows: result.rows, error: null as null | { code?: string; message: string } };
    } catch (error) {
      await db.exec('rollback to savepoint caller; release savepoint caller');
      return { rows: [], error: error as { code?: string; message: string } };
    }
  }
  const adminClaims = () => db.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.aal', 'aal2', true), set_config('request.jwt.claims', $2, true)",
    [admin, JSON.stringify({ sub: admin, aal: 'aal2' })]);
  const def = async (fn: string) => (await db.query<{ d: string }>('select pg_get_functiondef($1::regprocedure) as d', [fn])).rows[0].d;

  it('al registrar una acción borra lo de más de 1 año y conserva lo más nuevo', async () => {
    await db.query("insert into public.admin_audit_log(at, action, target) values (now() - interval '13 months', 'viejo', 'x'), (now() - interval '11 months', 'reciente', 'x')");
    expect((await as('authenticated', admin, "insert into public.system_config(key, value) values('support_phone', '5490000000001') on conflict (key) do update set value = excluded.value")).error).toBeNull();
    const actions = (await db.query<{ action: string }>('select action from public.admin_audit_log order by id')).rows.map((r) => r.action);
    expect(actions).toEqual(['reciente', 'system_config.upsert']);
  });

  it('el chequeo del último admin se hace bajo un bloqueo único (dos admins a la vez no lo pasan)', async () => {
    const body = await def('public.protect_last_admin()');
    expect(body).toMatch(/pg_advisory_xact_lock\(hashtextextended\('pesito:protect_last_admin'[\s\S]*not exists/);
    // Bloquear la fila del otro admin causaba un interbloqueo (CI de main, d86ba3d).
    expect(body).not.toMatch(/for (share|update)\s*;/i);
  });

  it('el último admin sigue protegido; con otro admin, puede dejar de serlo', async () => {
    await adminClaims();
    await db.exec('savepoint last');
    await expect(db.query("update public.profiles set role = 'client' where id = $1", [admin])).rejects.toThrow(/LAST_ADMIN/);
    await db.exec('rollback to savepoint last');
    await expect(db.query('delete from auth.users where id = $1', [admin])).rejects.toThrow(/LAST_ADMIN/);
    await db.exec('rollback to savepoint last; release savepoint last');
    await db.query("update public.profiles set role = 'admin' where id = $1", [clientA]);
    await db.query("update public.profiles set role = 'client' where id = $1", [admin]);
    expect((await db.query('select role from public.profiles where id = $1', [admin])).rows).toEqual([{ role: 'client' }]);
  });

  it('las dos funciones siguen sin poder ejecutarse por ningún rol de la API', async () => {
    for (const fn of ['public.protect_last_admin()', 'public.audit_admin_change()']) {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        expect((await db.query<{ ok: boolean }>('select has_function_privilege($1, $2, $3) as ok', [role, fn, 'execute'])).rows[0].ok, fn + ' ' + role).toBe(false);
      }
    }
  });
});
