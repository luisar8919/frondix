-- Correr esto una vez en Supabase > SQL Editor
-- Asignacion de vendedor por cliente/prospecto en el Pipeline (migracion 22).
-- on delete set null: si se borra la cuenta del vendedor, el cliente queda
-- sin asignar en vez de romper la fila.
alter table etapas_cliente add column if not exists vendedor_id uuid references auth.users(id) on delete set null;
