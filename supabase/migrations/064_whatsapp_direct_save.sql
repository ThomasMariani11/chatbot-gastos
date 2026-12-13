-- 064: guardado directo por WhatsApp y DESHACER (decisión del propietario, 02/12 y 13/12/2026).
-- Un movimiento simple que el parser local entiende completo (uno solo, sin cuotas, sin datos
-- faltantes) se guarda confirmado en el mismo paso que marca el mensaje como aplicado: hereda la
-- idempotencia de la cola (un reintento o un reenvío de Meta no lo guarda dos veces) y el bot
-- responde un solo mensaje. DESHACER anula el último guardado directo de menos de 24 horas.
--
-- Interruptor system_config.whatsapp_direct_save: 'off' (por defecto), 'admin' (solo cuentas
-- administradoras) u 'on'. Cualquier otro valor equivale a 'off'. Apagado, o con una lista de más
-- de un día, la acción 'direct' se comporta exactamente como 'add' (va a la lista, como antes).
--
-- apply_whatsapp_job se modifica por reemplazo sobre la definición vigente (patrón de 061/062):
-- mismo dueño, permisos, SECURITY DEFINER y search_path. Aborta sin cambios si el ancla no aparece
-- exactamente una vez. El runtime anterior del webhook nunca envía 'direct' ni 'undo': es compatible.
begin;
set local lock_timeout = '5s';

-- 1. Registro de guardados directos (para DESHACER).
create table public.whatsapp_direct_saves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Si el movimiento se borra desde la app, DESHACER ya no tiene nada que anular.
  transaction_id uuid references public.transactions(id) on delete set null,
  wa_message_id text not null unique,
  saved_at timestamptz not null default clock_timestamp(),
  undone_at timestamptz
);
create index whatsapp_direct_saves_user_saved on public.whatsapp_direct_saves(user_id, saved_at desc, id desc);
alter table public.whatsapp_direct_saves enable row level security;
revoke all on public.whatsapp_direct_saves from public, anon, authenticated, service_role;

-- 2. Interruptor, apagado por defecto. No pisa un valor ya cargado.
insert into public.system_config(key, value) values ('whatsapp_direct_save', 'off')
on conflict (key) do nothing;

create function public.whatsapp_direct_save_enabled(p_user uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select case coalesce((select value from public.system_config where key = 'whatsapp_direct_save'), 'off')
    when 'on' then true
    when 'admin' then exists (select 1 from public.profiles where id = p_user and role = 'admin')
    else false
  end
$$;

-- 3. Guardar directo y DESHACER. Solo auxiliar interno de apply_whatsapp_job, bajo su lease.
create function public.whatsapp_direct_action(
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

revoke all on function public.whatsapp_direct_save_enabled(uuid) from public, anon, authenticated, service_role;
revoke all on function public.whatsapp_direct_action(uuid, uuid, boolean, text, jsonb) from public, anon, authenticated, service_role;

-- 4. apply_whatsapp_job: las ramas nuevas van antes del control de lista vieja, para que DESHACER
-- no quede retenido. 'direct' apagado o con lista vieja pasa a 'add' y sigue el camino de siempre.
do $migration$
declare
  definition text;
  anchor constant text := $old$    select * into g from public.draft_groups where user_id=u and status='open' for update;
    if g.id is not null and g.last_activity_at<clock_timestamp()-interval '24 hours' and action not in ('resume','discard','cancel') then$old$;
  patched constant text := $new$    select * into g from public.draft_groups where user_id=u and status='open' for update;
    -- 064: guardado directo. Apagado, o con una lista de más de un día, va a la lista como antes.
    if action='direct' and (not public.whatsapp_direct_save_enabled(u)
        or (g.id is not null and g.last_activity_at<clock_timestamp()-interval '24 hours')) then
      action:='add';
    end if;
    if action in ('direct','undo') then
      reply:=public.whatsapp_direct_action(q.id,u,g.id is not null,action,p_action);
    elsif g.id is not null and g.last_activity_at<clock_timestamp()-interval '24 hours' and action not in ('resume','discard','cancel') then$new$;
  hits integer;
  -- Sin retornos de carro: el archivo puede llegar con CRLF (checkout o git archive en Windows).
  old_text constant text := replace(anchor, chr(13), '');
  new_text constant text := replace(patched, chr(13), '');
begin
  select replace(pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure), chr(13), '') into definition;
  hits := (char_length(definition) - char_length(replace(definition, old_text, ''))) / char_length(old_text);
  if hits <> 1 or position('whatsapp_direct_action' in definition) > 0 then
    raise exception 'M064_APPLY_DEFINITION_UNEXPECTED %', hits;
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
  if position('whatsapp_direct_action' in pg_get_functiondef(fn)) = 0 then
    raise exception 'M064_APPLY_NOT_UPDATED';
  end if;
  foreach helper in array array[fn, 'public.whatsapp_direct_save_enabled(uuid)'::regprocedure,
      'public.whatsapp_direct_action(uuid,uuid,boolean,text,jsonb)'::regprocedure] loop
    if not (select prosecdef from pg_proc where oid = helper)
       or not (select 'search_path=pg_catalog, public' = any(proconfig) from pg_proc where oid = helper) then
      raise exception 'M064_FUNCION_INESPERADA %', helper;
    end if;
    if has_function_privilege('anon', helper, 'execute') or has_function_privilege('authenticated', helper, 'execute') then
      raise exception 'M064_PERMISOS %', helper;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.whatsapp_direct_saves', 'select')
     or has_table_privilege('authenticated', 'public.whatsapp_direct_saves', 'select') then
    raise exception 'M064_TABLA_ABIERTA';
  end if;
end;
$verify$;

notify pgrst, 'reload schema';
commit;
