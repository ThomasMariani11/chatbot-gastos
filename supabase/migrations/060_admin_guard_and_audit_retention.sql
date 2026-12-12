-- Menores de la Fase 4 (SEC-18), decididos por el propietario el 30/11/2026. Hoy hay un solo admin;
-- esto deja preparado el caso de que haya más de uno.
-- 1. protect_last_admin: dos admins que se quitan el rol (o se borran) al mismo tiempo podían pasar
--    los dos el chequeo y dejar la cuenta sin admin. Ahora el chequeo se hace bajo un bloqueo único,
--    así el segundo ve lo que hizo el primero y falla con LAST_ADMIN.
-- 2. admin_audit_log: se conserva 1 año. Lo más viejo se borra cada vez que se registra una acción
--    (son pocas y la tabla es chica: no hace falta un cron nuevo).
-- Compatible: solo redefine dos funciones de la 058; los triggers, permisos y datos no cambian.
begin;
set local lock_timeout = '5s';

create or replace function public.protect_last_admin() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role is distinct from 'admin') then
    -- Serializa a quienes quitan un admin; la consulta siguiente ve lo ya confirmado por el otro
    -- (READ COMMITTED, el aislamiento de la API). Sin FOR SHARE: cada baja ya tiene su propia fila
    -- bloqueada al llegar acá, y bloquear la fila del otro admin causaba un interbloqueo.
    perform pg_advisory_xact_lock(hashtextextended('pesito:protect_last_admin', 0));
    if not exists (select 1 from public.profiles where role = 'admin' and id <> old.id) then
      raise exception 'LAST_ADMIN' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.protect_last_admin() from public, anon, authenticated, service_role;

create or replace function public.audit_admin_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  delete from public.admin_audit_log where at < clock_timestamp() - interval '1 year';
  if tg_table_name = 'profiles' then
    insert into public.admin_audit_log(actor, action, target, detail)
      values (auth.uid(), 'profile.role', new.id::text, jsonb_build_object('from', old.role, 'to', new.role));
    return new;
  elsif tg_table_name = 'system_config' then
    insert into public.admin_audit_log(actor, action, target, detail)
      values (auth.uid(), case when tg_op = 'DELETE' then 'system_config.delete' else 'system_config.upsert' end,
              coalesce(new.key, old.key), case when tg_op = 'DELETE' then null else jsonb_build_object('value', new.value) end);
    return coalesce(new, old);
  else
    insert into public.admin_audit_log(actor, action, target) values (auth.uid(), 'invitation_code.delete', old.code);
    return old;
  end if;
end $$;
revoke all on function public.audit_admin_change() from public, anon, authenticated, service_role;

commit;
