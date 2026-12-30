import { NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";

const DURACION_MINUTOS = 10;

// Genera el código de un solo uso para el deep-link de Telegram
// (t.me/<bot>?start=<token>) -- reemplaza al empresaId crudo, que no es
// secreto (aparece en el link del catálogo público) y permitía que cualquiera
// vinculara su chat a los avisos de una empresa ajena solo con escribirle
// "/start <empresaId>" al bot. Solo dueño/admin puede pedirlo, y expira rápido.
export async function POST() {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });

  const { data: { user } } = await supabase.auth.getUser();
  const { data: miMembresia } = await supabase.from("miembros").select("rol").eq("empresa_id", sesion.empresaId).eq("user_id", user!.id).single();
  if (!miMembresia || (miMembresia.rol !== "dueno" && miMembresia.rol !== "admin")) {
    return NextResponse.json({ error: "Solo el dueño o un admin pueden hacer esto" }, { status: 403 });
  }

  const token = crypto.randomUUID();
  const exp = new Date(Date.now() + DURACION_MINUTOS * 60 * 1000).toISOString();
  const { error } = await supabase.from("empresas").update({ telegram_link_token: token, telegram_link_token_exp: exp }).eq("id", sesion.empresaId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ token });
}
