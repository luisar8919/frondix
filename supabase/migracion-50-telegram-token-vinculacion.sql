-- Correr esto una vez en Supabase > SQL Editor
-- Fix de seguridad: el /start del bot de Telegram aceptaba el empresaId crudo
-- como prueba de que quien escribe es dueño/admin de esa empresa -- pero el
-- empresaId no es secreto (aparece en el link del catalogo publico), asi que
-- cualquiera podia vincular su chat a los avisos de una empresa ajena.
-- Ahora el deep-link usa un token de un solo uso, de corta duracion, generado
-- SOLO desde el dashboard ya logueado como dueno/admin (ver
-- /api/telegram/generar-codigo).
alter table empresas add column if not exists telegram_link_token text;
alter table empresas add column if not exists telegram_link_token_exp timestamptz;
