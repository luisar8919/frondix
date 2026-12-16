import { NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { enviosWhatsappEsteMes } from "@/lib/whatsappMetricas";
import type { Regla } from "@/lib/reglas";

// Version GET de /dashboard/notificaciones (que hoy consulta Supabase directo
// desde el navegador con la clave publica + /api/reglas) para la app nativa:
// un solo JSON con todo lo que esa pantalla necesita. Solo lectura -- editar
// sigue siendo desde Condicionales/Mi empresa, igual que en la web.
export async function GET() {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });

  const [{ data: empresa }, whatsappEsteMes, { data: entrantes }, { data: datasets }] = await Promise.all([
    supabase.from("empresas").select("telefono, telegram_chat_id").eq("id", sesion.empresaId).single(),
    enviosWhatsappEsteMes(supabase, sesion.empresaId),
    supabase
      .from("whatsapp_mensajes_entrantes")
      .select("id, telefono, mensaje, recibido_en")
      .eq("empresa_id", sesion.empresaId)
      .order("recibido_en", { ascending: false })
      .limit(10),
    supabase.from("datasets").select("id, nombre, reglas").eq("empresa_id", sesion.empresaId),
  ]);

  const avisosPersonalizados = (datasets ?? [])
    .map((d) => ({
      datasetId: d.id as string,
      nombre: d.nombre as string,
      avisos: ((d.reglas as Regla[]) ?? [])
        .filter((r) => r.accion.tipo === "notificacion_push")
        .map((r) => ({
          titulo: r.accion.tipo === "notificacion_push" ? r.accion.titulo || "(sin titulo)" : "",
          canales: r.accion.tipo === "notificacion_push" ? (r.accion.canales?.length ? r.accion.canales : ["push"]) : ["push"],
        })),
    }))
    .filter((m) => m.avisos.length > 0);

  return NextResponse.json({
    telefono: empresa?.telefono ?? null,
    telegramChatId: empresa?.telegram_chat_id ?? null,
    whatsappEsteMes,
    mensajesEntrantes: entrantes ?? [],
    avisosPersonalizados,
  });
}
