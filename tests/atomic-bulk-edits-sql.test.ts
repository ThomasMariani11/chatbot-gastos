import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';

// Migración 061: una corrección múltiple del borrador de WhatsApp se aplica entera o no se aplica.
// Datos ficticios. Esquema con las migraciones reales 001–060; la 061 al final.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');

describe('061: correcciones múltiples todo o nada', { timeout: 120_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '61000000-0000-4000-8000-000000000001';
  const user = '61000000-0000-4000-8000-000000000002';
  const token = '61100000-0000-4000-8000-000000000001';
  let definitionBefore = '';
  let propertiesBefore: unknown[] = [];
  const propertiesSql = `select pg_get_userbyid(p.proowner) as owner, p.proacl::text as proacl, p.prosecdef, p.proconfig
    from pg_proc p where p.oid = 'public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure`;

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
    await db.query('insert into public.invitation_codes(code, duration_days) values($1, 30)', ['PESO-E1-2026']);
    await db.query('insert into auth.users(id, email, raw_user_meta_data) values($1, $2, $3)',
      [user, 'e1@example.invalid', JSON.stringify({ invitation_code: 'PESO-E1-2026', first_name: 'Cliente', last_name: 'Prueba' })]);
    // Vínculo activo ficticio: apply_whatsapp_job exige que el número siga vinculado a la cuenta.
    await db.query(`insert into public.whatsapp_links(user_id, wa_id, status, linked_at) values($1, 'synthetic-bot', 'active', now())
      on conflict (user_id) do update set wa_id=excluded.wa_id, status='active', linked_at=excluded.linked_at`, [user]);
    definitionBefore = (await db.query<{ d: string }>("select pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure) d")).rows[0].d;
    propertiesBefore = (await db.query(propertiesSql)).rows;
  }, 120_000);

  afterAll(async () => { await db.close(); });

  async function setupJob(name: string) {
    const group = (await db.query<{ id: string }>(
      "insert into public.draft_groups(user_id,status,version) values($1,'open',1) returning id", [user])).rows[0].id;
    for (let position = 1; position <= 3; position++) {
      await db.query(
        "insert into public.draft_items(group_id,user_id,position,kind,description,amount,currency,status,occurred_on) values($1,$2,$3,'expense',$4,$5,'ARS','pending','2026-12-04')",
        [group, user, position, 'Compra ficticia ' + position, position * 100]);
    }
    const job = (await db.query<{ id: string }>(
      "insert into public.whatsapp_message_queue(wa_message_id,wa_id,user_id,payload,queue_version,status,attempts,effect_applied) values($1,'synthetic-bot',$2,'{}',2,'processing',1,false) returning id",
      [name, user])).rows[0].id;
    await db.query("insert into public.whatsapp_worker_state(wa_id,lease_token,lease_until,user_id) values('synthetic-bot',$1,clock_timestamp()+interval '1 minute',$2) on conflict(wa_id) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until,user_id=excluded.user_id", [token, user]);
    await db.query("insert into public.whatsapp_user_leases(user_id,lease_token,lease_until) values($1,$2,clock_timestamp()+interval '1 minute') on conflict(user_id) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until", [user, token]);
    return { group, job };
  }
  const apply = (job: string, action: unknown) => db.query<{ result: { effect_applied: boolean; reply_text: string | null } }>(
    'select public.apply_whatsapp_job($1,$2,$3) as result', [job, token, JSON.stringify(action)]);
  const items = async (group: string) => (await db.query<{ position: number; amount: string; kind: string; category: string | null }>(
    "select i.position,i.amount,i.kind,c.name as category from public.draft_items i left join public.categories c on c.id=i.category_id where i.group_id=$1 order by i.position", [group])).rows
    .map(r => [r.position, Number(r.amount), r.kind, r.category]);
  const version = async (group: string) => (await db.query<{ v: number }>('select version v from public.draft_groups where id=$1', [group])).rows[0].v;

  async function inTransaction(work: () => Promise<void>) {
    await db.exec("begin; update public.whatsapp_queue_control set enabled=true;");
    try { await work(); } finally { await db.exec('rollback;'); }
  }

  it('la migración solo cambia el bucle y conserva dueño, permisos, SECURITY DEFINER y search_path', async () => {
    await db.exec(await readFile(new URL('061_atomic_bulk_draft_edits.sql', migrationUrl)));
    const after = (await db.query<{ d: string }>("select pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure) d")).rows[0].d;
    expect(after).toContain('pesito_bulk_edit_rejected');
    expect(after).not.toBe(definitionBefore);
    expect((await db.query(propertiesSql)).rows).toEqual(propertiesBefore);
    expect((await db.query<{ n: number }>("select count(*)::int n from pg_proc where proname='apply_whatsapp_job'")).rows[0].n).toBe(1);
  });

  it('todas válidas: aplica cada edición y sube la versión una vez', () => inTransaction(async () => {
    const { group, job } = await setupJob('m061-ok');
    const action = { kind: 'edit', position: 1, group_id: group, version: 1, edits: [
      { position: 1, patch: { category: 'Salud' } }, { position: 2, patch: { amount: 300 } }, { position: 3, patch: { kind: 'income' } }] };
    expect((await apply(job, action)).rows[0].result.effect_applied).toBe(true);
    expect(await items(group)).toEqual([[1, 100, 'expense', 'Salud'], [2, 300, 'expense', null], [3, 300, 'income', 'Otros']]);
    expect(await version(group)).toBe(2);
  }));

  it('una categoría inexistente no aplica ninguna edición y avisa la categoría', () => inTransaction(async () => {
    const { group, job } = await setupJob('m061-category');
    const before = await items(group);
    const action = { kind: 'edit', position: 1, group_id: group, version: 1, edits: [
      { position: 2, patch: { amount: 999 } }, { position: 1, patch: { category: 'Categoría ficticia inexistente' } }] };
    const result = (await apply(job, action)).rows[0].result;
    expect(result.reply_text).toContain('No encontré esa categoría');
    expect(await items(group)).toEqual(before);
    expect(await version(group)).toBe(1);
  }));

  it('un número inexistente al final deshace las anteriores', () => inTransaction(async () => {
    const { group, job } = await setupJob('m061-target');
    const before = await items(group);
    const action = { kind: 'edit', position: 1, group_id: group, version: 1, edits: [
      { position: 1, patch: { amount: 111 } }, { position: 2, patch: { amount: 222 } }, { position: 9, patch: { amount: 333 } }] };
    const result = (await apply(job, action)).rows[0].result;
    expect(result.reply_text).toContain('No encontré ese número');
    expect(await items(group)).toEqual(before);
    expect(await version(group)).toBe(1);
  }));

  it('una edición única conserva el comportamiento anterior', () => inTransaction(async () => {
    const { group, job } = await setupJob('m061-single');
    const result = (await apply(job, { kind: 'edit', position: 2, group_id: group, version: 1, patch: { amount: 250 } })).rows[0].result;
    expect(result.effect_applied).toBe(true);
    expect((await items(group))[1]).toEqual([2, 250, 'expense', null]);
  }));
});
