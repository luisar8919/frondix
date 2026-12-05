-- Correr esto una vez en Supabase > SQL Editor
-- "Usar mesas/sillas/turnos en paralelo" en Punto de Venta (pestaña Vender de
-- Atención): apagado por defecto para cualquier negocio -- se prende por
-- módulo desde "Editar módulo y campos" (ver EditarTabla.tsx) o al crearlo
-- desde el onboarding si el dueño contesta que sí a esa pregunta.
alter table datasets add column if not exists usa_mesas boolean not null default false;
