-- Correr esto una vez en Supabase > SQL Editor
-- Rellena con un valor por defecto la clave p_key en todos los registros de
-- un dataset que todavía NO la tengan -- se usa al activar una automatización
-- del Catálogo (recetas.ts, "columnaFaltante") que necesita un campo que el
-- módulo no tenía antes (ej. "Stock mínimo" en 0, "Estado" en "Activo"): la
-- columna se agrega a `datasets.columnas` desde el PUT normal, y esto llena
-- las filas YA EXISTENTES para que el valor no quede vacío/indefinido. Mismo
-- patrón que quitar_columna (migracion-04): security invoker, las reglas de
-- RLS de `records` siguen aplicando igual.
create or replace function public.rellenar_campo_nuevo(p_dataset uuid, p_key text, p_valor jsonb) returns void
  language sql security invoker set search_path = public as $$
  update public.records set data = data || jsonb_build_object(p_key, p_valor), updated_at = now()
  where dataset_id = p_dataset and not (data ? p_key)
$$;

revoke all on function public.rellenar_campo_nuevo(uuid, text, jsonb) from public, anon;
grant execute on function public.rellenar_campo_nuevo(uuid, text, jsonb) to authenticated;
