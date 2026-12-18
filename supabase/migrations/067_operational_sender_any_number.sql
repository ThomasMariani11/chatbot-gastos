-- 067: los códigos de renovación y las alertas al administrador también salen con un número propio.
-- Decisión del propietario (18/12/2026): el bot pasa del número de prueba de Meta a una línea propia.
--
-- Hasta acá el emisor aprobado solo podía tener el formato de prueba 1555XXXXXXX, y con otro número
-- esos envíos quedaban en espera sin aviso. Ahora vale cualquier número E.164 de 8 a 15 dígitos.
-- Se conserva la protección: antes de cada envío el webhook compara este número con el que Meta
-- informa para el emisor configurado. Un valor inválido o vacío deja la columna en null, para que
-- no quede aprobado un número anterior. La columna conserva su nombre heredado.
--
-- Expansiva y compatible: el webhook anterior sigue aceptando solo números de prueba, así que con
-- un número propio no envía nada hasta publicar el nuevo, igual que hoy.
begin;
set local lock_timeout = '5s';

-- 1. Formato del emisor aprobado.
do $constraint$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.whatsapp_ops_config'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%verified_test_sender_digits%' loop
    execute format('alter table public.whatsapp_ops_config drop constraint %I', c.conname);
  end loop;
end $constraint$;
alter table public.whatsapp_ops_config add constraint whatsapp_ops_config_sender_digits_check
  check (verified_test_sender_digits ~ '^[1-9][0-9]{7,14}$');

-- 2. Sincronización desde el número del bot que carga el administrador.
create or replace function public.sync_whatsapp_bot_phone_ops() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare digits text;
begin
 if new.key = 'whatsapp_bot_phone' then
  digits := regexp_replace(coalesce(new.value, ''), '[^0-9]', '', 'g');
  update public.whatsapp_ops_config
     set verified_test_sender_digits = case when digits ~ '^[1-9][0-9]{7,14}$' then digits end
   where singleton;
 end if;
 return new;
end $$;

-- 3. claim_subscription_renewal_notice: igual a 044 salvo el formato del respaldo desde system_config.
create or replace function public.claim_subscription_renewal_notice(p_token uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare n public.subscription_renewal_notices; r public.subscription_renewal_requests; c public.invitation_codes; expected text;
begin
 if p_token is null then raise exception 'Token requerido.'; end if;
 update public.subscription_renewal_notices set state='uncertain',finished_at=clock_timestamp(),lease_until=null where state='sending' and lease_until<clock_timestamp();
 if not (select enabled from public.whatsapp_queue_control where singleton) or exists(select 1 from public.system_config where key='bot_active' and value='false') then return null; end if;
 select coalesce(
   verified_test_sender_digits,
   (select regexp_replace(value, '[^0-9]', '', 'g') from public.system_config where key='whatsapp_bot_phone' and regexp_replace(value, '[^0-9]', '', 'g') ~ '^[1-9][0-9]{7,14}$')
 ) into expected from public.whatsapp_ops_config where singleton;
 if expected is null then return null; end if;
 select * into n from public.subscription_renewal_notices where state='pending' and available_at<=clock_timestamp() order by available_at,id limit 1 for update skip locked;
 if not found then return null; end if;
 select * into r from public.subscription_renewal_requests where id=n.request_id;
 select * into c from public.invitation_codes where id=r.code_id;
 if r.state<>'paid' or c.id is null or c.is_used then
  update public.subscription_renewal_notices set state='cancelled',finished_at=clock_timestamp() where id=n.id; return null; end if;
 if not exists(select 1 from public.whatsapp_links w join public.profiles p on p.id=w.user_id
   join public.app_settings a on a.user_id=p.id where p.id=r.user_id and p.role='client' and p.subscription_status<>'suspended'
   and a.whatsapp_responses_enabled and w.status='active' and w.wa_id=r.wa_id and w.linked_at is not distinct from r.linked_at) then
  update public.subscription_renewal_notices set state='blocked',finished_at=clock_timestamp() where id=n.id; return null; end if;
 if not public.subscription_renewal_window(r.id) then
  update public.subscription_renewal_notices set state='waiting_window' where id=n.id; return null; end if;
 update public.subscription_renewal_notices set state='sending',attempts=attempts+1,token=p_token,lease_until=clock_timestamp()+interval '2 minutes' where id=n.id;
 return jsonb_build_object('id',n.id,'to',r.wa_id,'test_sender_digits',expected,'code',c.code,'duration_days',r.duration_days);
end $$;

revoke all on function public.sync_whatsapp_bot_phone_ops() from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_renewal_notice(uuid) from public,anon,authenticated;
grant execute on function public.claim_subscription_renewal_notice(uuid) to service_role;

-- 4. Sincronización inicial con el número cargado hoy.
update public.whatsapp_ops_config
   set verified_test_sender_digits = (
     select case when d ~ '^[1-9][0-9]{7,14}$' then d end
       from (select regexp_replace(value, '[^0-9]', '', 'g') as d from public.system_config where key = 'whatsapp_bot_phone') s)
 where singleton and exists (select 1 from public.system_config where key = 'whatsapp_bot_phone');

-- 5. Verificación.
do $verify$
declare f regprocedure;
begin
  foreach f in array array['public.sync_whatsapp_bot_phone_ops()'::regprocedure,
                           'public.claim_subscription_renewal_notice(uuid)'::regprocedure] loop
    if not (select prosecdef and 'search_path=pg_catalog, public' = any(proconfig) from pg_proc where oid = f) then
      raise exception 'M067_FUNCION_INESPERADA %', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'M067_PERMISOS %', f;
    end if;
  end loop;
  if position('1555' in pg_get_functiondef('public.claim_subscription_renewal_notice(uuid)'::regprocedure)) > 0 then
    raise exception 'M067_CLAIM_NO_ACTUALIZADA';
  end if;
end $verify$;

notify pgrst, 'reload schema';
commit;
