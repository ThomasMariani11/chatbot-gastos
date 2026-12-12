import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseLinkCommand } from '../supabase/functions/whatsapp-webhook/link-code.ts';

// Cambio de marca a HormiGuita (migración 062): texto del bot al vincular WhatsApp.
// Datos ficticios. Esquema con las migraciones reales 001–061; la 062 se aplica al final.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const OK_REPLY = '¡Listo! Tu WhatsApp quedó vinculado con HormiGuita ✅\nYa podés mandarme tus gastos e ingresos, por ejemplo:\n👉 "Gasté 1500 en súper"';

describe('Marca HormiGuita en el texto de vinculación (migración 062)', { timeout: 120_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '62000000-0000-4000-8000-000000000001';
  const client = '62000000-0000-4000-8000-000000000002';
  const token = '62100000-0000-4000-8000-000000000001';
  const sender = 'synthetic-brand-062';
  const propertiesSql = `select p.proname, pg_get_userbyid(p.proowner) as owner, p.proacl::text as proacl, p.prosecdef, p.proconfig
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'apply_whatsapp_job'`;
  let propertiesBefore: unknown[];
  let migration062: string;

  beforeAll(async () => {
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
    `);
    await db.query("insert into auth.users(id, email) values($1, 'admin@example.invalid')", [admin]);
    const migrations = (await readdir(migrationUrl)).filter((m) => /^\d+.*\.sql$/.test(m)).sort();
    for (const m of migrations.filter((m) => m < '021')) {
      if (m === '002_enable_realtime.sql') continue;
      let sql = await readFile(new URL(m, migrationUrl));
      if (m === '001_initial.sql') sql = sql.replace('create extension if not exists pgcrypto;', '');
      await db.exec(sql.replace(/^﻿/, ''));
    }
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
    for (const m of migrations.filter((m) => m >= '021' && m < '062')) {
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
    // Cliente activo por el alta real (código de invitación ficticio).
    await db.exec("insert into public.invitation_codes(code, duration_days) values('PESO-MARCA-2026', 30)");
    await db.query(`insert into auth.users(id, email, raw_user_meta_data) values($1, 'marca@example.invalid', '{"invitation_code":"PESO-MARCA-2026"}')`, [client]);
    propertiesBefore = (await db.query(propertiesSql)).rows;
    migration062 = await readFile(new URL('062_brand_hormiguita.sql', migrationUrl));
    await db.exec(migration062);
  }, 120_000);

  afterAll(async () => { await db.close(); });
  beforeEach(async () => { await db.exec('begin; update public.whatsapp_queue_control set enabled = true'); });
  afterEach(async () => { await db.exec('rollback'); });

  async function requestCode(actor: string): Promise<string> {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [actor]);
    await db.exec('set local role authenticated');
    const result = await db.query<{ r: { code: string } }>('select public.request_whatsapp_link_code() as r');
    await db.exec('reset role');
    return result.rows[0].r.code;
  }

  async function applyLink(hash: string): Promise<string> {
    await db.query('insert into public.whatsapp_worker_state(wa_id) values($1) on conflict do nothing', [sender]);
    await db.query('select public.claim_whatsapp_actor($1, $2)', [sender, token]);
    const job = (await db.query<{ id: string }>(
      `insert into public.whatsapp_message_queue(wa_message_id, wa_id, payload, queue_version, status, attempts)
       values('msg-brand-062', $1, '{"type":"text"}', 2, 'processing', 1) returning id`, [sender])).rows[0];
    const res = await db.query<{ r: { reply_text: string } }>(
      'select public.apply_whatsapp_job($1, $2, $3::jsonb) as r', [job.id, token, JSON.stringify({ kind: 'link', hash })]);
    return res.rows[0].r.reply_text;
  }

  it('al vincular, el bot responde con el nombre HormiGuita', async () => {
    const code = await requestCode(client);
    const reply = await applyLink(sha256(parseLinkCommand('vincular ' + code.toLowerCase())!));
    expect(reply).toBe(OK_REPLY);
    const link = (await db.query<{ wa_id: string; status: string }>('select wa_id, status from public.whatsapp_links where user_id = $1', [client])).rows[0];
    expect(link).toEqual({ wa_id: sender, status: 'active' });
  });

  it('no quedan textos de Pesito en las funciones de la base', async () => {
    const rows = (await db.query<{ proname: string }>(
      "select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%Pesito%'")).rows;
    expect(rows).toEqual([]);
  });

  it('conserva dueño, permisos, SECURITY DEFINER y search_path de apply_whatsapp_job', async () => {
    expect((await db.query(propertiesSql)).rows).toEqual(propertiesBefore);
    expect((await db.query<{ anon: boolean; authenticated: boolean }>(
      `select has_function_privilege('anon', 'public.apply_whatsapp_job(uuid,uuid,jsonb)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.apply_whatsapp_job(uuid,uuid,jsonb)', 'execute') as authenticated`)).rows[0])
      .toEqual({ anon: false, authenticated: false });
  });

  it('aplicarla de nuevo aborta sin cambiar la función', async () => {
    const before = (await db.query<{ d: string }>("select pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure) as d")).rows[0].d;
    await db.exec('savepoint again');
    await expect(db.exec(migration062.replace(/^begin;\n/m, '').replace(/^commit;\n?/m, ''))).rejects.toThrow(/BRAND_HORMIGUITA_DEFINITION_UNEXPECTED/);
    await db.exec('rollback to savepoint again');
    const after = (await db.query<{ d: string }>("select pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure) as d")).rows[0].d;
    expect(after).toBe(before);
  });
});
