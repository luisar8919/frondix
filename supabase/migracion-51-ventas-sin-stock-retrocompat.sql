-- Correr esto una vez en Supabase > SQL Editor
-- Nuevo: una venta que deja el Stock/insumos en negativo ahora se BLOQUEA por
-- defecto (ver permitirSinStock en reglas.ts) a menos que lo marques en
-- Automatizaciones. Para que ningun negocio que YA tenia "Ajustar Stock
-- automaticamente" activo (antes de este cambio) se encuentre con ventas
-- bloqueadas sin haberlo elegido, esto marca permitirSinStock=true en TODAS
-- las reglas ajustar_stock que ya existian -- mismo comportamiento de siempre
-- (la venta se guarda igual, queda como "Venta prometida"). Solo una regla
-- ajustar_stock NUEVA (creada despues de correr esto) empieza bloqueando por
-- defecto.
update datasets
set reglas = (
  select jsonb_agg(
    case
      when (regla->'accion'->>'tipo') = 'ajustar_stock' and (regla->'accion'->'permitirSinStock') is null
        then jsonb_set(regla, '{accion,permitirSinStock}', 'true'::jsonb)
      else regla
    end
  )
  from jsonb_array_elements(reglas) as regla
)
where reglas is not null and reglas::text like '%ajustar_stock%';
