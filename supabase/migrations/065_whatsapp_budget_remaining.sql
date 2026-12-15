-- 065: cuánto queda del presupuesto en cada respuesta de guardado (decisión del propietario, 14/12/2026).
-- Cuando el bot guarda al menos un gasto en pesos con fecha del mes en curso (mes de Argentina) y
-- la cuenta tiene presupuesto para ese mes, la respuesta suma una línea:
--   🎯 Te quedan $ 12.345 del presupuesto      (o)      ⚠️ Te pasaste $ 1.500,50 del presupuesto
-- Es una línea dentro de la misma respuesta al mensaje del usuario: no es un envío nuevo ni pago.
-- Sin presupuesto, gastos en dólares, ingresos o fechas de otro mes: sin línea, como antes.
--
-- Presupuesto y gastos con la misma regla que whatsapp_monthly_summary (036): budgets del primer día
-- del mes y suma de transacciones confirmadas de tipo gasto en ARS del mes. Nunca suma dólares.
-- Si el cálculo fallara, la línea se omite: el guardado no depende de ella.
--
-- whatsapp_direct_action (064) se redefine completa con la línea agregada. apply_whatsapp_job se
-- modifica por reemplazo sobre la definición vigente (patrón de 061/062/064): mismo dueño, permisos,
-- SECURITY DEFINER y search_path. Aborta sin cambios si el ancla no aparece exactamente una vez.
-- No cambia el contrato con el webhook: el texto lo arma la base dentro del paso idempotente.
begin;
set local lock_timeout = '5s';

-- 1. Línea de presupuesto del mes en curso. null si no hay presupuesto (o si algo no cierra).
create function public.whatsapp_budget_line(p_user uuid) returns text
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  first_day date := date_trunc('month', (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date)::date;
  next_month date := (first_day + interval '1 month')::date;
  v_budget numeric;
  v_spent numeric;
  v_rest numeric;
  cents bigint;
  amount text;
begin
  if p_user is null then return null; end if;
  select amount_ars into v_budget from public.budgets where user_id = p_user and month = first_day;
  if v_budget is null or v_budget <= 0 or v_budget::text in ('NaN', 'Infinity', '-Infinity') then return null; end if;
  select coalesce(sum(amount_ars), 0) into v_spent from public.transactions
    where user_id = p_user and status = 'confirmed' and kind = 'expense' and currency = 'ARS'
      and occurred_on >= first_day and occurred_on < next_month;
  if v_spent::text in ('NaN', 'Infinity', '-Infinity') then return null; end if;
  v_rest := v_budget - v_spent;
  -- Mismo formato que money() del webhook (monthly-summary.ts): "$ 12.345,67", sin ",00".
  cents := round(abs(v_rest) * 100)::bigint;
  amount := '$ ' || regexp_replace((cents / 100)::text, '(\d)(?=(\d{3})+$)', '\1.', 'g')
    || case when cents % 100 <> 0 then ',' || lpad((cents % 100)::text, 2, '0') else '' end;
  if v_rest >= 0 then
    return '🎯 Te quedan ' || amount || ' del presupuesto';
  end if;
  return '⚠️ Te pasaste ' || amount || ' del presupuesto';
exception when others then
  return null;
end $$;

-- 2. Para CONFIRMAR: la línea solo si la lista confirmada incluyó un gasto ARS que cae en el mes en
-- curso (en cuotas, si alguna cuota cae en este mes, igual que confirm_draft_group las fecha).
create function public.whatsapp_group_budget_line(p_user uuid, p_group uuid) returns text
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  first_day date := date_trunc('month', (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date)::date;
begin
  if not exists (
    select 1 from public.draft_items i
    where i.group_id = p_group and i.user_id = p_user and i.status = 'confirmed'
      and i.kind = 'expense' and i.currency = 'ARS'
      and case when i.installments <= 1 then date_trunc('month', i.occurred_on)::date = first_day
        else first_day between to_date(coalesce(i.first_installment_month, to_char(i.occurred_on, 'YYYY-MM')), 'YYYY-MM')
          and (to_date(coalesce(i.first_installment_month, to_char(i.occurred_on, 'YYYY-MM')), 'YYYY-MM')
            + make_interval(months => i.installments - 1))::date
        end
  ) then
    return null;
  end if;
  return public.whatsapp_budget_line(p_user);
exception when others then
  return null;
end $$;

revoke all on function public.whatsapp_budget_line(uuid) from public, anon, authenticated, service_role;
revoke all on function public.whatsapp_group_budget_line(uuid, uuid) from public, anon, authenticated, service_role;

-- 3. Guardado directo (064) con la línea de presupuesto. Idéntica a 064 salvo el bloque marcado 065.
create or replace function public.whatsapp_direct_action(
  p_queue_id uuid,
  p_user uuid,
  p_open_list boolean,
  p_kind text,
  p_action jsonb
) returns text
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  q public.whatsapp_message_queue;
  item jsonb;
  v_category uuid;
  v_tx uuid;
  v_reply text;
  v_budget_line text;
  d public.whatsapp_direct_saves;
  v_description text;
  nothing constant text := E'No tengo nada para deshacer 🤔\nDESHACER anula el último gasto o ingreso que guardé al toque, durante 24 horas. Para otros, borralo desde la app.';
begin
  select * into q from public.whatsapp_message_queue where id = p_queue_id;
  if q.id is null or p_user is null then raise exception 'QUEUE_INVALID_STATE'; end if;

  if p_kind = 'direct' then
    -- Defensa en la base: solo un movimiento completo, sin cuotas.
    if jsonb_typeof(p_action->'items') is distinct from 'array' or jsonb_array_length(p_action->'items') <> 1 then
      raise exception 'QUEUE_INVALID_DIRECT';
    end if;
    item := p_action->'items'->0;
    if item->>'kind' is null or item->>'kind' not in ('expense', 'income')
       or coalesce((item->>'installments')::integer, 1) <> 1
       or item->>'totalAmountArs' is null or (item->>'totalAmountArs')::numeric <= 0
       or nullif(btrim(item->>'description'), '') is null
       or item->>'occurredOn' is null
       or coalesce(item->>'currency', 'ARS') not in ('ARS', 'USD')
       or jsonb_array_length(coalesce(item->'missingFields', '[]'::jsonb)) > 0 then
      raise exception 'QUEUE_INVALID_DIRECT';
    end if;
    -- Misma resolución de categoría que la lista ('add'): por nombre y, si no existe, "Otros".
    select id into v_category from public.categories where user_id = p_user and kind = (item->>'kind')::public.transaction_kind
      and lower(name) = lower(coalesce(item->>'category', 'Otros')) limit 1;
    if v_category is null then
      select id into v_category from public.categories where user_id = p_user and kind = (item->>'kind')::public.transaction_kind and name = 'Otros' limit 1;
    end if;
    insert into public.transactions(user_id, kind, description, amount_ars, currency, occurred_on, category_id, status, source,
      confidence, wa_message_id, installment_count, confirmed_at)
    values (p_user, (item->>'kind')::public.transaction_kind, btrim(item->>'description'), (item->>'totalAmountArs')::numeric,
      coalesce(item->>'currency', 'ARS'), (item->>'occurredOn')::date, v_category, 'confirmed',
      coalesce(nullif(q.payload->>'type', ''), 'text'), coalesce((item->>'confidence')::numeric, 1),
      q.wa_message_id || ':1', 1, clock_timestamp())
    returning id into v_tx;
    insert into public.whatsapp_direct_saves(user_id, transaction_id, wa_message_id) values (p_user, v_tx, q.wa_message_id);
    v_reply := coalesce(left(nullif(btrim(p_action->>'reply_text'), ''), 1000),
      E'¡Listo! Guardé el movimiento ✅\nSi está mal, respondé *DESHACER*.');
    -- 065: cuánto queda del presupuesto, si fue un gasto en pesos del mes en curso. Va junto al
    -- gasto, antes del primer párrafo aparte ("¿Está mal? Respondé *DESHACER*."); si no hay, al final.
    if item->>'kind' = 'expense' and coalesce(item->>'currency', 'ARS') = 'ARS'
       and date_trunc('month', (item->>'occurredOn')::date)
         = date_trunc('month', (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date) then
      v_budget_line := public.whatsapp_budget_line(p_user);
      if v_budget_line is not null then
        v_reply := case when position(E'\n\n' in v_reply) > 0
          then overlay(v_reply placing E'\n' || v_budget_line || E'\n\n' from position(E'\n\n' in v_reply) for 2)
          else v_reply || E'\n' || v_budget_line end;
      end if;
    end if;
    if p_open_list then
      v_reply := v_reply || E'\n\n📋 Ojo: tenés una lista sin confirmar.\nEscribí RESUMEN para verla.';
    end if;
    return v_reply;
  end if;

  if p_kind = 'undo' then
    select * into d from public.whatsapp_direct_saves where user_id = p_user
      order by saved_at desc, id desc limit 1 for update;
    if d.id is null or d.saved_at < clock_timestamp() - interval '24 hours' then return nothing; end if;
    if d.undone_at is not null then
      return E'Ese ya lo deshice ✅\nPara borrar otro movimiento, hacelo desde la app.';
    end if;
    update public.transactions set status = 'cancelled'
      where id = d.transaction_id and user_id = p_user and status = 'confirmed'
      returning description into v_description;
    if v_description is null then return nothing; end if;
    update public.whatsapp_direct_saves set undone_at = clock_timestamp() where id = d.id;
    return '↩️ Listo, deshice *' || replace(v_description, '*', '') || E'*.\nNo quedó guardado. Si querés, mandalo de nuevo.';
  end if;

  raise exception 'QUEUE_INVALID_ACTION';
end $$;

revoke all on function public.whatsapp_direct_action(uuid, uuid, boolean, text, jsonb) from public, anon, authenticated, service_role;

-- 4. apply_whatsapp_job: después de un CONFIRMAR exitoso, la línea de presupuesto.
do $migration$
declare
  definition text;
  anchor constant text := $old$          else E'No pude guardar la lista 😕\n'||(outcome->>'error') end;
        if (outcome->>'success')::boolean then$old$;
  patched constant text := $new$          else E'No pude guardar la lista 😕\n'||(outcome->>'error') end;
        if (outcome->>'success')::boolean then
          -- 065: cuánto queda del presupuesto, si la lista tenía un gasto en pesos del mes en curso.
          reply:=reply||coalesce(E'\n'||public.whatsapp_group_budget_line(u,g.id),'');$new$;
  hits integer;
  -- Sin retornos de carro: el archivo puede llegar con CRLF (checkout o git archive en Windows).
  old_text constant text := replace(anchor, chr(13), '');
  new_text constant text := replace(patched, chr(13), '');
begin
  select replace(pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure), chr(13), '') into definition;
  hits := (char_length(definition) - char_length(replace(definition, old_text, ''))) / char_length(old_text);
  if hits <> 1 or position('whatsapp_group_budget_line' in definition) > 0
     or position('whatsapp_direct_action' in definition) = 0 then
    raise exception 'M065_APPLY_DEFINITION_UNEXPECTED %', hits;
  end if;
  execute replace(definition, old_text, new_text);
end;
$migration$;

-- 5. Verificación.
do $verify$
declare
  fn constant regprocedure := 'public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure;
  helper regprocedure;
begin
  if position('whatsapp_group_budget_line' in pg_get_functiondef(fn)) = 0 then
    raise exception 'M065_APPLY_NOT_UPDATED';
  end if;
  if position('whatsapp_budget_line' in pg_get_functiondef('public.whatsapp_direct_action(uuid,uuid,boolean,text,jsonb)'::regprocedure)) = 0 then
    raise exception 'M065_DIRECT_NOT_UPDATED';
  end if;
  foreach helper in array array[fn, 'public.whatsapp_budget_line(uuid)'::regprocedure,
      'public.whatsapp_group_budget_line(uuid,uuid)'::regprocedure,
      'public.whatsapp_direct_action(uuid,uuid,boolean,text,jsonb)'::regprocedure] loop
    if not (select prosecdef from pg_proc where oid = helper)
       or not (select 'search_path=pg_catalog, public' = any(proconfig) from pg_proc where oid = helper) then
      raise exception 'M065_FUNCION_INESPERADA %', helper;
    end if;
    if has_function_privilege('anon', helper, 'execute') or has_function_privilege('authenticated', helper, 'execute') then
      raise exception 'M065_PERMISOS %', helper;
    end if;
  end loop;
end;
$verify$;

notify pgrst, 'reload schema';
commit;
