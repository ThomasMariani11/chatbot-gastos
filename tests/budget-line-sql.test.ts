import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile as readSqlFile, readdir } from 'node:fs/promises';

// Migración 065: cuánto queda del presupuesto en cada respuesta de guardado (14/12/2026).
// Datos ficticios. Esquema con las migraciones reales 001–064; la 065 al final.
const readFile = async (path: URL | string) => (await readSqlFile(path, 'utf8')).replace(/\r\n/g, '\n');

describe('065: línea de presupuesto al guardar', { timeout: 180_000 }, () => {
  const db = new PGlite();
  const migrationUrl = new URL('../supabase/migrations/', import.meta.url);
  const admin = '65000000-0000-4000-8000-000000000001';
  const user = '65000000-0000-4000-8000-000000000002';
  const token = '65100000-0000-4000-8000-000000000001';
  const waId = 'synthetic-budget';
  const fn = 'public.apply_whatsapp_job(uuid,uuid,jsonb)';
  const propertiesSql = `select pg_get_userbyid(p.proowner) as owner, p.proacl::text as proacl, p.prosecdef, p.proconfig
    from pg_proc p where p.oid = '${fn}'::regprocedure`;
  let definitionBefore = '';
  let propertiesBefore: unknown[] = [];
  // Fechas relativas al mes en curso de Argentina, como la función.
  let today = '';
  let monthStart = '';
  let previousMonth = '';
  let previousMonthLabel = '';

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
    for (const m of migrations.filter((m) => m >= '021' && m < '065')) {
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
    await db.query('insert into public.invitation_codes(code, duration_days) values($1, 30)', ['PESO-P1-2026']);
    await db.query('insert into auth.users(id, email, raw_user_meta_data) values($1, $2, $3)',
      [user, 'p1@example.invalid', JSON.stringify({ invitation_code: 'PESO-P1-2026', first_name: 'Cliente', last_name: 'Prueba' })]);
    await db.query(`insert into public.whatsapp_links(user_id, wa_id, status, linked_at) values($1, $2, 'active', now())
      on conflict (user_id) do update set wa_id=excluded.wa_id, status='active', linked_at=excluded.linked_at`, [user, waId]);
    await db.query("insert into public.system_config(key,value) values('whatsapp_direct_save','on') on conflict(key) do update set value='on'");
    definitionBefore = (await db.query<{ d: string }>(`select pg_get_functiondef('${fn}'::regprocedure) d`)).rows[0].d;
    propertiesBefore = (await db.query(propertiesSql)).rows;
    const dates = (await db.query<{ today: string; start: string; prev: string; label: string }>(`
      select d::text as today, date_trunc('month', d)::date::text as start,
        (date_trunc('month', d) - interval '1 month')::date::text as prev,
        to_char(date_trunc('month', d) - interval '1 month', 'YYYY-MM') as label
      from (select (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date as d) x`)).rows[0];
    today = dates.today; monthStart = dates.start; previousMonth = dates.prev; previousMonthLabel = dates.label;
  }, 180_000);

  afterAll(async () => { await db.close(); });

  let jobCounter = 0;
  async function setupJob(extra: { confirmGroup?: { id: string; version: number } } = {}) {
    const waMessageId = `wamid.budget-${String(++jobCounter).padStart(4, '0')}`;
    const job = (await db.query<{ id: string }>(
      `insert into public.whatsapp_message_queue(wa_message_id,wa_id,user_id,payload,queue_version,status,attempts,effect_applied,
         confirmation_group_id,confirmation_version)
       values($1,$2,$3,'{"type":"text"}',2,'processing',1,false,$4,$5) returning id`,
      [waMessageId, waId, user, extra.confirmGroup?.id ?? null, extra.confirmGroup?.version ?? null])).rows[0].id;
    await db.query(`insert into public.whatsapp_worker_state(wa_id,lease_token,lease_until,user_id,summary_pending,shown_group_id,shown_version)
      values($1,$2,clock_timestamp()+interval '1 minute',$3,false,$4,$5)
      on conflict(wa_id) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until,user_id=excluded.user_id,
        summary_pending=false,shown_group_id=excluded.shown_group_id,shown_version=excluded.shown_version`,
      [waId, token, user, extra.confirmGroup?.id ?? null, extra.confirmGroup?.version ?? null]);
    await db.query(`insert into public.whatsapp_user_leases(user_id,lease_token,lease_until) values($1,$2,clock_timestamp()+interval '1 minute')
      on conflict(user_id) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until`, [user, token]);
    return job;
  }

  const apply = async (job: string, action: unknown) => (await db.query<{ result: { effect_applied: boolean; reply_text: string | null } }>(
    'select public.apply_whatsapp_job($1,$2,$3) as result', [job, token, JSON.stringify(action)])).rows[0].result;
  const replyText = '✅ Guardé *Gasto* Café — $ 2.500 · Restaurantes y delivery · hoy\n\n¿Está mal? Respondé *DESHACER*.';
  // La línea va junto al gasto; la pregunta de DESHACER queda al final.
  const withLine = (line: string) => replyText.replace('\n\n', `\n${line}\n\n`);
  const direct = (overrides: Record<string, unknown> = {}) => ({
    kind: 'direct',
    items: [{
      kind: 'expense', description: 'Café', totalAmountArs: 2500, currency: 'ARS', occurredOn: today,
      category: 'Restaurantes y delivery', installments: 1, firstInstallmentMonth: null, confidence: 0.95, missingFields: [],
      ...overrides,
    }],
    reply_text: replyText,
  });
  const setBudget = (amount: number, month = monthStart) => db.query(
    `insert into public.budgets(user_id, month, amount_ars) values($1,$2,$3)
     on conflict (user_id, month) do update set amount_ars=excluded.amount_ars`, [user, month, amount]);
  const addExpense = (amount: number, occurredOn = today, currency = 'ARS', kind = 'expense', status = 'confirmed') => db.query(
    `insert into public.transactions(user_id, kind, description, amount_ars, currency, occurred_on, status, source, installment_count)
     values($1,$2,'Gasto ficticio previo',$3,$4,$5,$6,'pwa',1)`, [user, kind, amount, currency, occurredOn, status]);
  const line = async () => (await db.query<{ l: string | null }>('select public.whatsapp_budget_line($1) l', [user])).rows[0].l;

  async function openGroup(items: Array<Record<string, unknown>>) {
    const group = (await db.query<{ id: string; version: number }>(
      "insert into public.draft_groups(user_id,status,version,last_activity_at) values($1,'open',1,clock_timestamp()) returning id, version",
      [user])).rows[0];
    let position = 0;
    for (const item of items) {
      const row = { kind: 'expense', amount: 1000, currency: 'ARS', occurred_on: today, installments: 1, first_installment_month: null, ...item };
      await db.query(
        `insert into public.draft_items(group_id,user_id,position,kind,description,amount,currency,status,occurred_on,installments,first_installment_month)
         values($1,$2,$3,$4,'Compra ficticia',$5,$6,'pending',$7,$8,$9)`,
        [group.id, user, ++position, row.kind, row.amount, row.currency, row.occurred_on, row.installments, row.first_installment_month]);
    }
    return group;
  }
  const confirm = async (items: Array<Record<string, unknown>>) => {
    const group = await openGroup(items);
    return apply(await setupJob({ confirmGroup: group }), { kind: 'confirm' });
  };

  async function inTransaction(work: () => Promise<void>) {
    await db.exec('begin; update public.whatsapp_queue_control set enabled=true;');
    try { await work(); } finally { await db.exec('rollback;'); }
  }

  it('la migración cambia la función sin tocar dueño, permisos, SECURITY DEFINER ni search_path', async () => {
    // Con CRLF, como llega en un checkout o git archive de Windows.
    await db.exec((await readFile(new URL('065_whatsapp_budget_remaining.sql', migrationUrl))).replace(/\n/g, '\r\n'));
    const after = (await db.query<{ d: string }>(`select pg_get_functiondef('${fn}'::regprocedure) d`)).rows[0].d;
    expect(after).not.toBe(definitionBefore);
    expect(after).toContain('whatsapp_group_budget_line');
    expect((await db.query(propertiesSql)).rows).toEqual(propertiesBefore);
    expect((await db.query<{ n: number }>("select count(*)::int n from pg_proc where proname='apply_whatsapp_job'")).rows[0].n).toBe(1);
  });

  it('las funciones auxiliares quedan cerradas para clientes y backend', async () => {
    for (const helper of ['public.whatsapp_budget_line(uuid)', 'public.whatsapp_group_budget_line(uuid,uuid)',
      'public.whatsapp_direct_action(uuid,uuid,boolean,text,jsonb)']) {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        expect((await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', '${helper}', 'execute') ok`)).rows[0].ok, `${role} ${helper}`).toBe(false);
      }
      expect((await db.query<{ d: boolean; c: string[] }>(`select prosecdef d, proconfig c from pg_proc where oid='${helper}'::regprocedure`)).rows[0])
        .toEqual({ d: true, c: ['search_path=pg_catalog, public'] });
    }
  });

  it('formato del importe igual a money() del webhook', () => inTransaction(async () => {
    expect(await line()).toBeNull();
    await setBudget(1234567.89);
    expect(await line()).toBe('🎯 Te quedan $ 1.234.567,89 del presupuesto');
    await setBudget(100000);
    expect(await line()).toBe('🎯 Te quedan $ 100.000 del presupuesto');
    await addExpense(99999.95);
    expect(await line()).toBe('🎯 Te quedan $ 0,05 del presupuesto');
    await addExpense(0.05);
    expect(await line()).toBe('🎯 Te quedan $ 0 del presupuesto');
    await addExpense(999);
    expect(await line()).toBe('⚠️ Te pasaste $ 999 del presupuesto');
  }));

  it('solo cuenta gastos ARS confirmados del mes en curso', () => inTransaction(async () => {
    await setBudget(50000);
    await setBudget(10, previousMonth);
    await addExpense(1000);
    await addExpense(7000, previousMonth);
    await addExpense(300, today, 'USD');
    await addExpense(4000, today, 'ARS', 'income');
    await addExpense(2000, today, 'ARS', 'expense', 'cancelled');
    expect(await line()).toBe('🎯 Te quedan $ 49.000 del presupuesto');
  }));

  it('guardado directo con presupuesto: agrega cuánto queda', () => inTransaction(async () => {
    await setBudget(100000);
    await addExpense(30000);
    const result = await apply(await setupJob(), direct({ totalAmountArs: 2500.5 }));
    expect(result.reply_text).toBe('✅ Guardé *Gasto* Café — $ 2.500 · Restaurantes y delivery · hoy\n🎯 Te quedan $ 67.499,50 del presupuesto\n\n¿Está mal? Respondé *DESHACER*.');
  }));

  it('guardado directo sin presupuesto: respuesta como antes', () => inTransaction(async () => {
    await setBudget(5000, previousMonth);
    const result = await apply(await setupJob(), direct());
    expect(result.reply_text).toBe(replyText);
  }));

  it('guardado directo pasado del presupuesto: avisa cuánto se pasó', () => inTransaction(async () => {
    await setBudget(1000);
    const result = await apply(await setupJob(), direct({ totalAmountArs: 2500.5 }));
    expect(result.reply_text).toBe(withLine('⚠️ Te pasaste $ 1.500,50 del presupuesto'));
  }));

  it('guardado directo en dólares, de otro mes o de un ingreso: sin línea', () => inTransaction(async () => {
    await setBudget(100000);
    for (const overrides of [{ currency: 'USD' }, { occurredOn: previousMonth }, { kind: 'income', category: 'Otros' }]) {
      const result = await apply(await setupJob(), direct(overrides));
      expect(result.reply_text, JSON.stringify(overrides)).toBe(replyText);
    }
    // Los tres se guardaron igual.
    expect((await db.query<{ n: number }>("select count(*)::int n from public.transactions where user_id=$1 and status='confirmed'", [user])).rows[0].n).toBe(3);
  }));

  it('guardado directo con una respuesta sin párrafos: la línea va al final', () => inTransaction(async () => {
    await setBudget(100000);
    const result = await apply(await setupJob(), { ...direct(), reply_text: null });
    expect(result.reply_text).toBe('¡Listo! Guardé el movimiento ✅\nSi está mal, respondé *DESHACER*.\n🎯 Te quedan $ 97.500 del presupuesto');
  }));

  it('guardado directo con lista abierta: la línea va antes del aviso de la lista', () => inTransaction(async () => {
    await setBudget(100000);
    await openGroup([{}]);
    const result = await apply(await setupJob(), direct());
    expect(result.reply_text).toBe(`${withLine('🎯 Te quedan $ 97.500 del presupuesto')}\n\n📋 Ojo: tenés una lista sin confirmar.\nEscribí RESUMEN para verla.`);
  }));

  it('reaplicar el mismo mensaje devuelve la misma respuesta y no guarda dos veces', () => inTransaction(async () => {
    await setBudget(100000);
    const job = await setupJob();
    const first = await apply(job, direct());
    await addExpense(5000);
    const second = await apply(job, direct());
    expect(second.reply_text).toBe(first.reply_text);
    expect((await db.query<{ n: number }>("select count(*)::int n from public.transactions where user_id=$1 and description='Café'", [user])).rows[0].n).toBe(1);
  }));

  it('CONFIRMAR con presupuesto: agrega cuánto queda después de guardar la lista', () => inTransaction(async () => {
    await setBudget(100000);
    const result = await confirm([{ amount: 1500 }, { amount: 2000, currency: 'USD' }]);
    expect(result.reply_text).toBe('¡Listo! Guardé 2 movimientos ✅\nLos ves en la app cuando quieras.\n🎯 Te quedan $ 98.500 del presupuesto');
  }));

  it('CONFIRMAR pasado del presupuesto', () => inTransaction(async () => {
    await setBudget(1000);
    const result = await confirm([{ amount: 1500 }]);
    expect(result.reply_text).toBe('¡Listo! Guardé 1 movimiento ✅\nLo ves en la app cuando quieras.\n⚠️ Te pasaste $ 500 del presupuesto');
  }));

  it('CONFIRMAR sin presupuesto: respuesta como antes', () => inTransaction(async () => {
    const result = await confirm([{ amount: 1500 }]);
    expect(result.reply_text).toBe('¡Listo! Guardé 1 movimiento ✅\nLo ves en la app cuando quieras.');
  }));

  it('CONFIRMAR solo con dólares, otro mes o ingresos: sin línea', () => inTransaction(async () => {
    await setBudget(100000);
    const result = await confirm([{ currency: 'USD' }, { occurred_on: previousMonth }, { kind: 'income' }]);
    expect(result.reply_text).toBe('¡Listo! Guardé 3 movimientos ✅\nLos ves en la app cuando quieras.');
  }));

  it('CONFIRMAR en cuotas: hay línea si alguna cuota cae en el mes en curso', () => inTransaction(async () => {
    await setBudget(100000);
    const result = await confirm([{ amount: 3000, occurred_on: previousMonth, installments: 3, first_installment_month: previousMonthLabel }]);
    // Cuotas de 1000: la del mes pasado no cuenta; la de este mes, sí.
    expect(result.reply_text).toBe('¡Listo! Guardé 1 movimiento ✅\nLo ves en la app cuando quieras.\n🎯 Te quedan $ 99.000 del presupuesto');
  }));

  it('CONFIRMAR fallido no agrega la línea', () => inTransaction(async () => {
    await setBudget(100000);
    const group = await openGroup([{ amount: 1500 }]);
    await db.query("update public.draft_items set missing_fields='{date}' where group_id=$1", [group.id]);
    const result = await apply(await setupJob({ confirmGroup: group }), { kind: 'confirm' });
    expect(result.reply_text).toMatch(/^No pude guardar la lista/);
    expect(result.reply_text).not.toContain('presupuesto');
  }));

  it('la migración no se aplica dos veces', async () => {
    await expect(db.exec(await readFile(new URL('065_whatsapp_budget_remaining.sql', migrationUrl)))).rejects.toThrow();
    await db.exec('rollback');
  });
});
