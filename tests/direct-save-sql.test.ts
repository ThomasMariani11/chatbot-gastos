import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';

// Migración 064: guardado directo por WhatsApp y DESHACER (13/12/2026).
// Datos ficticios. Esquema con las migraciones reales 001–063; la 064 al final.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');

describe('064: guardado directo y DESHACER', { timeout: 180_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '64000000-0000-4000-8000-000000000001';
  const user = '64000000-0000-4000-8000-000000000002';
  const token = '64100000-0000-4000-8000-000000000001';
  const fn = 'public.apply_whatsapp_job(uuid,uuid,jsonb)';
  const propertiesSql = `select pg_get_userbyid(p.proowner) as owner, p.proacl::text as proacl, p.prosecdef, p.proconfig
    from pg_proc p where p.oid = '${fn}'::regprocedure`;
  let definitionBefore = '';
  let propertiesBefore: unknown[] = [];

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
    for (const m of migrations.filter((m) => m >= '021' && m < '064')) {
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
    await db.query('insert into public.invitation_codes(code, duration_days) values($1, 30)', ['PESO-D1-2026']);
    await db.query('insert into auth.users(id, email, raw_user_meta_data) values($1, $2, $3)',
      [user, 'd1@example.invalid', JSON.stringify({ invitation_code: 'PESO-D1-2026', first_name: 'Cliente', last_name: 'Prueba' })]);
    await db.query(`insert into public.whatsapp_links(user_id, wa_id, status, linked_at) values($1, 'synthetic-direct', 'active', now())
      on conflict (user_id) do update set wa_id=excluded.wa_id, status='active', linked_at=excluded.linked_at`, [user]);
    definitionBefore = (await db.query<{ d: string }>(`select pg_get_functiondef('${fn}'::regprocedure) d`)).rows[0].d;
    propertiesBefore = (await db.query(propertiesSql)).rows;
  }, 180_000);

  afterAll(async () => { await db.close(); });

  let jobCounter = 0;
  async function setupJob(options: { openList?: boolean; staleList?: boolean; owner?: string } = {}) {
    const owner = options.owner ?? user;
    const waId = owner === user ? 'synthetic-direct' : 'synthetic-direct-admin';
    let group: string | null = null;
    if (options.openList || options.staleList) {
      group = (await db.query<{ id: string }>(
        `insert into public.draft_groups(user_id,status,version,last_activity_at) values($1,'open',1,
           clock_timestamp() - ($2 || ' hours')::interval) returning id`, [owner, options.staleList ? '30' : '0'])).rows[0].id;
      await db.query(
        "insert into public.draft_items(group_id,user_id,position,kind,description,amount,currency,status,occurred_on) values($1,$2,1,'expense','Compra ficticia',1000,'ARS','pending','2026-12-13')",
        [group, owner]);
    }
    const waMessageId = `wamid.direct-${String(++jobCounter).padStart(4, "0")}`;
    const job = (await db.query<{ id: string }>(
      `insert into public.whatsapp_message_queue(wa_message_id,wa_id,user_id,payload,queue_version,status,attempts,effect_applied)
       values($1,$2,$3,'{"type":"text"}',2,'processing',1,false) returning id`, [waMessageId, waId, owner])).rows[0].id;
    await db.query(`insert into public.whatsapp_worker_state(wa_id,lease_token,lease_until,user_id) values($1,$2,clock_timestamp()+interval '1 minute',$3)
      on conflict(wa_id) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until,user_id=excluded.user_id`, [waId, token, owner]);
    await db.query(`insert into public.whatsapp_user_leases(user_id,lease_token,lease_until) values($1,$2,clock_timestamp()+interval '1 minute')
      on conflict(user_id) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until`, [owner, token]);
    return { group, job, waMessageId };
  }

  const apply = async (job: string, action: unknown) => (await db.query<{ result: { effect_applied: boolean; reply_text: string | null } }>(
    'select public.apply_whatsapp_job($1,$2,$3) as result', [job, token, JSON.stringify(action)])).rows[0].result;
  const setMode = (mode: string | null) => mode === null
    ? db.query("delete from public.system_config where key='whatsapp_direct_save'")
    : db.query(`insert into public.system_config(key,value) values('whatsapp_direct_save',$1)
        on conflict(key) do update set value=excluded.value`, [mode]);
  const movement = (overrides: Record<string, unknown> = {}) => ({
    kind: 'expense', description: 'Café', totalAmountArs: 2500, currency: 'ARS', occurredOn: '2026-12-13',
    category: 'Restaurantes y delivery', installments: 1, firstInstallmentMonth: null, confidence: 0.95, missingFields: [],
    ...overrides,
  });
  const direct = (overrides: Record<string, unknown> = {}) => ({
    kind: 'direct', items: [movement(overrides)],
    reply_text: '✅ Guardé *Gasto* Café — $ 2.500 · Restaurantes y delivery · hoy\n\n¿Está mal? Respondé *DESHACER*.',
  });
  const transactions = async (owner = user) => (await db.query<{ description: string; amount_ars: string; status: string; source: string; wa_message_id: string; category: string; installment_count: number; currency: string; occurred_on: string }>(
    `select t.description,t.amount_ars,t.status,t.source,t.wa_message_id,c.name as category,t.installment_count,t.currency,t.occurred_on::text
       from public.transactions t left join public.categories c on c.id=t.category_id where t.user_id=$1 order by t.wa_message_id`, [owner])).rows;
  const pendingItems = async (owner = user) => (await db.query<{ n: number }>(
    "select count(*)::int n from public.draft_items where user_id=$1 and status='pending'", [owner])).rows[0].n;

  async function inTransaction(work: () => Promise<void>) {
    await db.exec('begin; update public.whatsapp_queue_control set enabled=true;');
    try { await work(); } finally { await db.exec('rollback;'); }
  }

  it('la migración agrega las ramas sin cambiar dueño, permisos, SECURITY DEFINER ni search_path', async () => {
    // Con CRLF, como llega en un checkout o git archive de Windows (el ensayo local lo detectó).
    await db.exec((await readFile(new URL('064_whatsapp_direct_save.sql', migrationUrl))).replace(/\n/g, '\r\n'));
    const after = (await db.query<{ d: string }>(`select pg_get_functiondef('${fn}'::regprocedure) d`)).rows[0].d;
    expect(after).not.toBe(definitionBefore);
    expect(after).toContain('whatsapp_direct_action');
    expect((await db.query(propertiesSql)).rows).toEqual(propertiesBefore);
    expect((await db.query<{ n: number }>("select count(*)::int n from pg_proc where proname='apply_whatsapp_job'")).rows[0].n).toBe(1);
  });

  it('las funciones auxiliares y la tabla quedan cerradas para clientes y backend', async () => {
    for (const helper of ['public.whatsapp_direct_action(uuid,uuid,boolean,text,jsonb)', 'public.whatsapp_direct_save_enabled(uuid)']) {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        expect((await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', '${helper}', 'execute') ok`)).rows[0].ok, `${role} ${helper}`).toBe(false);
      }
      expect((await db.query<{ d: boolean; c: string[] }>(`select prosecdef d, proconfig c from pg_proc where oid='${helper}'::regprocedure`)).rows[0])
        .toEqual({ d: true, c: ['search_path=pg_catalog, public'] });
    }
    for (const role of ['anon', 'authenticated']) {
      expect((await db.query<{ ok: boolean }>(`select has_table_privilege('${role}', 'public.whatsapp_direct_saves', 'select') ok`)).rows[0].ok).toBe(false);
    }
    expect((await db.query<{ rls: boolean }>("select relrowsecurity rls from pg_class where oid='public.whatsapp_direct_saves'::regclass")).rows[0].rls).toBe(true);
  });

  it('el interruptor arranca apagado', async () => {
    expect((await db.query<{ value: string }>("select value from public.system_config where key='whatsapp_direct_save'")).rows[0].value).toBe('off');
  });

  it('apagado: el movimiento va a la lista, como hoy', () => inTransaction(async () => {
    await setMode('off');
    const { job } = await setupJob();
    const result = await apply(job, direct());
    expect(result.effect_applied).toBe(true);
    expect(result.reply_text).toBeNull();
    expect(await transactions()).toEqual([]);
    expect(await pendingItems()).toBe(1);
  }));

  it('un valor desconocido o ausente equivale a apagado', () => inTransaction(async () => {
    for (const mode of ['ON', 'si', null]) {
      await setMode(mode);
      const { job } = await setupJob();
      await apply(job, direct());
    }
    expect(await transactions()).toEqual([]);
    expect(await pendingItems()).toBe(3);
  }));

  it('prendido: guarda el movimiento confirmado y responde una sola vez', () => inTransaction(async () => {
    await setMode('on');
    const { job, waMessageId } = await setupJob();
    const result = await apply(job, direct());
    expect(result.reply_text).toBe('✅ Guardé *Gasto* Café — $ 2.500 · Restaurantes y delivery · hoy\n\n¿Está mal? Respondé *DESHACER*.');
    expect(await transactions()).toEqual([{
      description: 'Café', amount_ars: '2500.00', status: 'confirmed', source: 'text', wa_message_id: `${waMessageId}:1`,
      category: 'Restaurantes y delivery', installment_count: 1, currency: 'ARS', occurred_on: '2026-12-13',
    }]);
    expect(await pendingItems()).toBe(0);
    const saves = (await db.query<{ n: number }>('select count(*)::int n from public.whatsapp_direct_saves where user_id=$1 and undone_at is null', [user])).rows[0].n;
    expect(saves).toBe(1);
    const state = (await db.query<{ summary_pending: boolean }>("select summary_pending from public.whatsapp_worker_state where wa_id='synthetic-direct'")).rows[0];
    expect(state.summary_pending).toBe(false);
  }));

  it('una categoría desconocida cae en Otros, como en la lista', () => inTransaction(async () => {
    await setMode('on');
    const { job } = await setupJob();
    await apply(job, direct({ category: 'Categoría ficticia inexistente' }));
    expect((await transactions())[0].category).toBe('Otros');
  }));

  it('reaplicar el mismo mensaje no guarda dos veces', () => inTransaction(async () => {
    await setMode('on');
    const { job } = await setupJob();
    const first = await apply(job, direct());
    const second = await apply(job, direct());
    expect(second.reply_text).toBe(first.reply_text);
    expect(await transactions()).toHaveLength(1);
  }));

  it('con una lista abierta: guarda directo, avisa y no toca la lista', () => inTransaction(async () => {
    await setMode('on');
    const { job, group } = await setupJob({ openList: true });
    const result = await apply(job, direct());
    expect(result.reply_text).toContain('¿Está mal? Respondé *DESHACER*.');
    expect(result.reply_text).toContain('📋 Ojo: tenés una lista sin confirmar.\nEscribí RESUMEN para verla.');
    expect(await transactions()).toHaveLength(1);
    expect(await pendingItems()).toBe(1);
    expect((await db.query<{ version: number }>('select version from public.draft_groups where id=$1', [group])).rows[0].version).toBe(1);
  }));

  it('con una lista de más de un día: retiene el mensaje como hoy, sin guardar', () => inTransaction(async () => {
    await setMode('on');
    const { job } = await setupJob({ staleList: true });
    const result = await apply(job, direct());
    expect(result.reply_text).toContain('RETOMAR');
    expect(await transactions()).toEqual([]);
  }));

  it('modo admin: solo las cuentas administradoras guardan directo', () => inTransaction(async () => {
    await setMode('admin');
    await db.query(`insert into public.whatsapp_links(user_id, wa_id, status, linked_at) values($1, 'synthetic-direct-admin', 'active', now())
      on conflict (user_id) do update set wa_id=excluded.wa_id, status='active', linked_at=excluded.linked_at`, [admin]);
    const client = await setupJob();
    await apply(client.job, direct());
    const owner = await setupJob({ owner: admin });
    await apply(owner.job, direct());
    expect(await transactions(user)).toEqual([]);
    expect(await pendingItems(user)).toBe(1);
    expect(await transactions(admin)).toHaveLength(1);
  }));

  it('rechaza un guardado directo que no es simple (defensa en la base)', () => inTransaction(async () => {
    await setMode('on');
    for (const action of [
      { ...direct(), items: [movement(), movement()] },
      direct({ installments: 3 }),
      direct({ totalAmountArs: null, missingFields: ['amount'] }),
      direct({ missingFields: ['review'] }),
    ]) {
      const { job } = await setupJob();
      await db.exec('savepoint invalid_direct');
      await expect(apply(job, action)).rejects.toThrow(/QUEUE_INVALID_DIRECT/);
      await db.exec('rollback to savepoint invalid_direct');
    }
    expect(await transactions()).toEqual([]);
  }));

  it('DESHACER anula el último guardado directo de menos de 24 h', () => inTransaction(async () => {
    await setMode('on');
    await apply((await setupJob()).job, direct());
    const result = await apply((await setupJob()).job, { kind: 'undo' });
    expect(result.reply_text).toBe('↩️ Listo, deshice *Café*.\nNo quedó guardado. Si querés, mandalo de nuevo.');
    expect((await transactions()).map((t) => t.status)).toEqual(['cancelled']);
  }));

  it('un segundo DESHACER no anula el anterior', () => inTransaction(async () => {
    await setMode('on');
    await apply((await setupJob()).job, direct({ description: 'Primero' }));
    await apply((await setupJob()).job, direct({ description: 'Segundo' }));
    await apply((await setupJob()).job, { kind: 'undo' });
    const again = await apply((await setupJob()).job, { kind: 'undo' });
    expect(again.reply_text).toBe('Ese ya lo deshice ✅\nPara borrar otro movimiento, hacelo desde la app.');
    expect((await transactions()).map((t) => [t.description, t.status])).toEqual([['Primero', 'confirmed'], ['Segundo', 'cancelled']]);
  }));

  it('DESHACER después de 24 h, sin guardados o con el movimiento ya borrado no anula nada', () => inTransaction(async () => {
    await setMode('on');
    const nothing = 'No tengo nada para deshacer 🤔\nDESHACER anula el último gasto o ingreso que guardé al toque, durante 24 horas. Para otros, borralo desde la app.';
    expect((await apply((await setupJob()).job, { kind: 'undo' })).reply_text).toBe(nothing);
    await apply((await setupJob()).job, direct({ description: 'Viejo' }));
    await db.query("update public.whatsapp_direct_saves set saved_at = clock_timestamp() - interval '25 hours' where user_id=$1", [user]);
    expect((await apply((await setupJob()).job, { kind: 'undo' })).reply_text).toBe(nothing);
    await apply((await setupJob()).job, direct({ description: 'Anterior' }));
    await apply((await setupJob()).job, direct({ description: 'Borrado en la app' }));
    await db.query("delete from public.transactions where user_id=$1 and description='Borrado en la app'", [user]);
    expect((await apply((await setupJob()).job, { kind: 'undo' })).reply_text).toBe(nothing);
    expect((await transactions()).map((t) => [t.description, t.status])).toEqual([['Viejo', 'confirmed'], ['Anterior', 'confirmed']]);
  }));

  it('DESHACER funciona aunque haya una lista de más de un día', () => inTransaction(async () => {
    await setMode('on');
    await apply((await setupJob()).job, direct());
    const result = await apply((await setupJob({ staleList: true })).job, { kind: 'undo' });
    expect(result.reply_text).toContain('deshice *Café*');
  }));

  it('borrar la cuenta borra sus guardados directos', () => inTransaction(async () => {
    await setMode('on');
    await apply((await setupJob()).job, direct());
    await db.query('delete from auth.users where id=$1', [user]);
    expect((await db.query<{ n: number }>('select count(*)::int n from public.whatsapp_direct_saves')).rows[0].n).toBe(0);
  }));
});
