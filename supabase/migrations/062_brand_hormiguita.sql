-- Cambio de marca: Pesito pasa a llamarse HormiGuita.
-- Único texto visible para el usuario que quedaba en la base: la respuesta del bot al vincular
-- WhatsApp dentro de public.apply_whatsapp_job. Solo cambia ese texto: misma lógica, mismos
-- controles y mismos permisos. Si el texto anterior no aparece exactamente una vez, aborta sin cambios.
-- La PWA no usa nada nuevo de esta migración; el contrato pasa a mínimo 062 por la política del paquete
-- (todo SQL distribuido exige revisar el mínimo). El rollback a la PWA publicada funciona con 061 o 062.
begin;

do $migration$
declare
  fn constant regprocedure := 'public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure;
  old_text constant text := 'quedó vinculado con Pesito ✅';
  new_text constant text := 'quedó vinculado con HormiGuita ✅';
  definition text;
  hits integer;
begin
  select replace(pg_get_functiondef(fn), chr(13), '') into definition;
  hits := (char_length(definition) - char_length(replace(definition, old_text, ''))) / char_length(old_text);
  if hits <> 1 or position(new_text in definition) > 0 then
    raise exception 'BRAND_HORMIGUITA_DEFINITION_UNEXPECTED %', hits;
  end if;
  execute replace(definition, old_text, new_text);
end;
$migration$;

-- Verificación.
do $verify$
declare
  fn constant regprocedure := 'public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure;
  definition text := pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure);
begin
  if position('quedó vinculado con HormiGuita ✅' in definition) = 0
     or position('Pesito' in definition) > 0 then
    raise exception 'BRAND_HORMIGUITA_NO_APLICADA';
  end if;
  if not (select prosecdef from pg_proc where oid = fn)
     or not (select 'search_path=pg_catalog, public' = any(proconfig) from pg_proc where oid = fn) then
    raise exception 'BRAND_HORMIGUITA_FUNCION_INESPERADA';
  end if;
  if has_function_privilege('anon', fn, 'execute')
     or has_function_privilege('authenticated', fn, 'execute') then
    raise exception 'BRAND_HORMIGUITA_PERMISOS';
  end if;
end;
$verify$;

notify pgrst, 'reload schema';
commit;
