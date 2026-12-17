-- 066: la persona puede descargar sus movimientos aunque su membresía esté vencida o pausada.
-- Decisión del propietario (17/12/2026), por el derecho de acceso a los datos propios.
--
-- Las políticas restrictivas de 012 ocultan los movimientos sin una membresía vigente: una lectura
-- directa devuelve cero filas, sin error, y la descarga saldría vacía. Esta función es la única
-- excepción: solo lectura, solo la cuenta de la sesión y solo las columnas del archivo. El resto del
-- acceso (Resumen, edición, categorías) sigue cerrado, y borrar la cuenta ya no dependía de la membresía.
--
-- Expansiva y compatible: una función nueva. Las versiones anteriores de la PWA no la usan.
begin;
set local lock_timeout = '5s';

create function public.export_my_transactions(p_after uuid default null, p_limit integer default 1000)
returns table(
  id uuid,
  occurred_on date,
  kind text,
  description text,
  amount_ars numeric,
  currency text,
  installment_number integer,
  installment_count integer,
  status text,
  category text
)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  return query
    select t.id, t.occurred_on, t.kind::text, t.description::text, t.amount_ars, t.currency::text,
           t.installment_number::integer, t.installment_count::integer, t.status::text, c.name::text
      from public.transactions t
      left join public.categories c on c.id = t.category_id and c.user_id = uid
     where t.user_id = uid
       and (p_after is null or t.id > p_after)
     order by t.id
     limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end $$;

revoke all on function public.export_my_transactions(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.export_my_transactions(uuid, integer) to authenticated;

do $verify$
declare fn constant regprocedure := 'public.export_my_transactions(uuid,integer)'::regprocedure;
begin
  if not (select prosecdef and 'search_path=pg_catalog, public' = any(proconfig) from pg_proc where oid = fn) then
    raise exception 'M066_FUNCION_INESPERADA';
  end if;
  if has_function_privilege('anon', fn, 'execute') or has_function_privilege('service_role', fn, 'execute')
     or not has_function_privilege('authenticated', fn, 'execute') then
    raise exception 'M066_PERMISOS';
  end if;
end $verify$;

notify pgrst, 'reload schema';
commit;
