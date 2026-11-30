-- OPS-06 (Fase 4, app): registro mínimo de errores de la PWA en la propia base, sin servicios externos.
-- Decisión del propietario (30/11/2026): opción A. Sin datos personales: tipo, mensaje corto limpiado,
-- pantalla, versión y fecha. Máximo 20 por cuenta por hora; se conservan 30 días. Solo el admin con MFA
-- ve un resumen, sin identificar al cliente. Los vencidos se borran en cada reporte nuevo, de cualquier cuenta.
-- Expansiva y compatible: una tabla y dos RPC nuevas.
begin;
set local lock_timeout = '5s';

create table public.client_error_reports(
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default clock_timestamp(),
  kind text not null check (kind in ('error', 'unhandledrejection', 'render')),
  message text not null check (char_length(message) between 1 and 200),
  screen text check (screen is null or char_length(screen) <= 40),
  app_version text check (app_version is null or char_length(app_version) <= 40)
);
create index client_error_reports_user_at on public.client_error_reports(user_id, at desc);
create index client_error_reports_at on public.client_error_reports(at desc);
alter table public.client_error_reports enable row level security;
revoke all on public.client_error_reports from public, anon, authenticated, service_role;
revoke all on sequence public.client_error_reports_id_seq from public, anon, authenticated, service_role;

-- Misma limpieza que la PWA (src/errorReporting.ts), por si llega un mensaje sin limpiar.
create function public.redact_client_error(p_text text, p_max integer) returns text
language sql immutable set search_path = pg_catalog, public as $$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''),
    '[[:alnum:]._%+-]+@[[:alnum:]._-]+', '…', 'g'),
    'https?://[^[:space:]]+', '…', 'g'),
    '[0-9][0-9.,]{3,}', '…', 'g'),
    '[[:space:]]+', ' ', 'g')), p_max)
$$;
revoke all on function public.redact_client_error(text, integer) from public, anon, authenticated, service_role;

create function public.report_client_error(p_kind text, p_message text, p_screen text, p_version text) returns boolean
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  uid uuid := auth.uid();
  clean text;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('error', 'unhandledrejection', 'render') then
    raise exception 'CLIENT_ERROR_KIND' using errcode = '22023';
  end if;
  -- Un bloqueo por cuenta hasta el fin de la transacción: llamadas en paralelo no pasan el tope por hora.
  perform pg_advisory_xact_lock(hashtextextended('client_error:' || uid::text, 0));
  clean := public.redact_client_error(p_message, 200);
  if clean = '' then clean := 'Sin mensaje'; end if;
  -- Retención: 30 días para todas las cuentas (con el índice por fecha), en cada reporte.
  delete from public.client_error_reports where at < clock_timestamp() - interval '30 days';
  -- Tope: 20 por cuenta por hora; lo demás se descarta sin error.
  if (select count(*) from public.client_error_reports where user_id = uid and at > clock_timestamp() - interval '1 hour') >= 20 then
    return false;
  end if;
  insert into public.client_error_reports(user_id, kind, message, screen, app_version)
  -- La versión es el hash del build: solo se quitan caracteres fuera de [A-Za-z0-9._-], sin la limpieza de números.
  values (uid, p_kind, clean, nullif(public.redact_client_error(p_screen, 40), ''),
          nullif(left(regexp_replace(coalesce(p_version, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), ''));
  return true;
end $$;
revoke all on function public.report_client_error(text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.report_client_error(text, text, text, text) to authenticated;

create function public.client_error_summary() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not public.is_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  return jsonb_build_object(
    'last_24h', (select count(*) from public.client_error_reports where at > clock_timestamp() - interval '24 hours'),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('at', at, 'kind', kind, 'message', message, 'screen', screen, 'version', app_version) order by at desc), '[]')
               from (select * from public.client_error_reports order by at desc limit 5) r)
  );
end $$;
revoke all on function public.client_error_summary() from public, anon, authenticated, service_role;
grant execute on function public.client_error_summary() to authenticated;

do $verify$
declare f regprocedure;
begin
  foreach f in array array['public.report_client_error(text,text,text,text)'::regprocedure, 'public.client_error_summary()'::regprocedure] loop
    if not (select prosecdef from pg_proc where oid = f)
       or not (select 'search_path=pg_catalog, public' = any(proconfig) from pg_proc where oid = f)
       or has_function_privilege('anon', f, 'execute') or has_function_privilege('service_role', f, 'execute')
       or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'OPS06_FUNCION_INESPERADA %', f;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.client_error_reports'::regclass)
     or has_table_privilege('authenticated', 'public.client_error_reports', 'select')
     or has_table_privilege('authenticated', 'public.client_error_reports', 'insert') then
    raise exception 'OPS06_PERMISOS_TABLA';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
commit;
