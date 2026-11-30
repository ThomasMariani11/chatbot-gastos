import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';

// OPS-06 (Fase 4, app): registro mínimo de errores de la PWA (migración 059). Datos ficticios.
// Emula los privilegios por defecto de Supabase. Migraciones reales 001–059.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');

describe('OPS-06: errores de la app (migración 059)', { timeout: 120_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '59000000-0000-4000-8000-000000000001';
  const clientA = '59000000-0000-4000-8000-000000000002';
  const clientB = '59000000-0000-4000-8000-000000000003';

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
    for (const m of migrations.filter((m) => m >= '021' && m < '060')) {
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
  const report = (actor: string, message: string, kind = 'error') =>
    as('authenticated', actor, 'select public.report_client_error($1, $2, $3, $4) as ok', [kind, message, 'dashboard', 'abc1234']);
  const stored = async (user: string) => (await db.query<{ message: string; kind: string; screen: string; app_version: string }>(
    'select kind, message, screen, app_version from public.client_error_reports where user_id = $1 order by id', [user])).rows;

  it('el cliente reporta un error, pero no puede leer ni escribir la tabla directo', async () => {
    expect((await report(clientA, 'TypeError: x is undefined')).rows).toEqual([{ ok: true }]);
    expect(await stored(clientA)).toEqual([{ kind: 'error', message: 'TypeError: x is undefined', screen: 'dashboard', app_version: 'abc1234' }]);
    expect((await as('authenticated', clientA, 'select id from public.client_error_reports')).error?.code).toBe('42501');
    expect((await as('authenticated', clientA, "insert into public.client_error_reports(user_id, kind, message) values($1, 'error', 'x')", [clientA])).error?.code).toBe('42501');
  });

  it('limpia correos, URLs y números largos, y recorta a 200 caracteres', async () => {
    await report(clientA, 'Falló para ana@example.com en https://example.test/x?y=1 con 5491100000000 y 1234 pesos ' + 'z'.repeat(300));
    const [row] = await stored(clientA);
    expect(row.message).not.toMatch(/ana@example\.com|https:\/\/|5491100000000|1234/);
    expect(row.message.length).toBeLessThanOrEqual(200);
  });

  it('guarda como máximo 20 por cuenta por hora; los demás se descartan sin error', async () => {
    for (let i = 0; i < 22; i++) await report(clientA, `Error ficticio ${'abc'.at(i % 3)}`);
    expect(await stored(clientA)).toHaveLength(20);
    expect((await report(clientA, 'Uno más')).rows).toEqual([{ ok: false }]);
    expect((await report(clientB, 'Otra cuenta')).rows).toEqual([{ ok: true }]);
  });

  it('borra los de más de 30 días de esa cuenta al reportar', async () => {
    await report(clientA, 'Viejo');
    await db.query("update public.client_error_reports set at = now() - interval '31 days' where user_id = $1", [clientA]);
    await report(clientA, 'Nuevo');
    expect((await stored(clientA)).map((r) => r.message)).toEqual(['Nuevo']);
  });

  it('el tope por hora se cuenta bajo un bloqueo de la cuenta (llamadas en paralelo no lo pasan)', async () => {
    const def = (await db.query<{ d: string }>("select pg_get_functiondef('public.report_client_error(text,text,text,text)'::regprocedure) as d")).rows[0].d;
    expect(def).toMatch(/pg_advisory_xact_lock\([\s\S]*count\(\*\)/);
  });

  it('los de más de 30 días se borran aunque esa cuenta no vuelva a reportar', async () => {
    await report(clientB, 'Viejo de otra cuenta');
    await db.query("update public.client_error_reports set at = now() - interval '31 days' where user_id = $1", [clientB]);
    await report(clientA, 'Cualquier reporte nuevo');
    expect(await stored(clientB)).toEqual([]);
  });

  it('la base también limpia correos con letras con acento y con guion bajo en el dominio', async () => {
    await report(clientA, 'Falló para josé@ejemplo_x.com');
    expect((await stored(clientA))[0].message).not.toMatch(/josé|ejemplo/);
  });

  it('valida el tipo y rechaza sin sesión; anon y service_role sin EXECUTE', async () => {
    expect((await report(clientA, 'x', 'otro')).error?.code).toBe('22023');
    expect((await as('anon', null, "select public.report_client_error('error', 'x', 'a', 'b')")).error?.code).toBe('42501');
    const can = async (role: string, fn: string) => (await db.query<{ ok: boolean }>('select has_function_privilege($1, $2, $3) as ok', [role, fn, 'execute'])).rows[0].ok;
    for (const fn of ['public.report_client_error(text,text,text,text)', 'public.client_error_summary()']) {
      expect(await can('anon', fn), fn).toBe(false);
      expect(await can('service_role', fn), fn).toBe(false);
      expect(await can('authenticated', fn), fn).toBe(true);
    }
  });

  it('el resumen es solo para el admin con MFA y no identifica al cliente', async () => {
    await report(clientA, 'Error A');
    await report(clientB, 'Error B', 'unhandledrejection');
    await db.query("update public.client_error_reports set at = now() - interval '2 days' where message = 'Error A'");
    expect((await as('authenticated', clientA, 'select public.client_error_summary() as r')).error?.code).toBe('42501');
    const summary = (await as('authenticated', admin, 'select public.client_error_summary() as r')).rows[0].r as { last_24h: number; recent: Array<Record<string, unknown>> };
    expect(summary.last_24h).toBe(1);
    expect(summary.recent.map((r) => r.message)).toEqual(['Error B', 'Error A']);
    expect(JSON.stringify(summary)).not.toContain(clientA);
    expect(Object.keys(summary.recent[0]).sort()).toEqual(['at', 'kind', 'message', 'screen', 'version']);
  });

  it('al borrar la cuenta se borran sus reportes', async () => {
    await report(clientA, 'Antes de borrar');
    await db.query('delete from auth.users where id = $1', [clientA]);
    expect(await stored(clientA)).toEqual([]);
  });
});
