-- 061: una corrección múltiple del borrador de WhatsApp se aplica entera o no se aplica.
-- Antes (042) el bucle contaba éxito si al menos un ítem se editaba: "el 1 categoría X y el 2 fue de 300"
-- con una categoría inexistente cambiaba solo el 2 y respondía como si todo hubiera salido bien.
-- Ahora, si una edición falla, un subbloque con excepción deshace las anteriores y la respuesta usa
-- el motivo de la que falló (categoría, lista cambiada, número inexistente). Solo cambia esa rama:
-- mismo dueño, permisos, SECURITY DEFINER y search_path (CREATE OR REPLACE desde la definición vigente).
begin;
set local lock_timeout = '5s';

do $migration$
declare
  definition text;
  old_loop text := $old$            affected:=0;
            for edit_elem in select * from jsonb_array_elements(p_action->'edits') loop
              outcome:=public.edit_pending_draft_item(
                (p_action->>'group_id')::uuid,
                u,
                (edit_elem->>'position')::integer,
                (p_action->>'version')::integer,
                edit_elem->'patch'
              );
              if (outcome->>'updated')::boolean then
                affected:=affected+1;
              end if;
            end loop;$old$;
  new_loop text := $new$            affected:=0;
            begin
              for edit_elem in select * from jsonb_array_elements(p_action->'edits') loop
                outcome:=public.edit_pending_draft_item(
                  (p_action->>'group_id')::uuid,
                  u,
                  (edit_elem->>'position')::integer,
                  (p_action->>'version')::integer,
                  edit_elem->'patch'
                );
                if not coalesce((outcome->>'updated')::boolean,false) then
                  raise exception using errcode='PE061', message='pesito_bulk_edit_rejected';
                end if;
                affected:=affected+1;
              end loop;
            exception when sqlstate 'PE061' then
              -- Deshace las ediciones previas del mismo mensaje; outcome conserva el motivo del fallo.
              affected:=0;
            end;$new$;
begin
  select replace(pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure), chr(13), '') into definition;
  if position(replace(old_loop, chr(13), '') in definition) = 0 then
    raise exception 'M061_APPLY_DEFINITION_UNEXPECTED';
  end if;
  execute replace(definition, replace(old_loop, chr(13), ''), replace(new_loop, chr(13), ''));
  if position('pesito_bulk_edit_rejected' in pg_get_functiondef('public.apply_whatsapp_job(uuid,uuid,jsonb)'::regprocedure)) = 0 then
    raise exception 'M061_APPLY_NOT_UPDATED';
  end if;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
