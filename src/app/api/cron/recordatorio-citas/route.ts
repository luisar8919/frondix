import { NextRequest, NextResponse } from "next/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { esAgenda, liberaElHorario } from "@/lib/agenda";
import { esRolProducto } from "@/lib/roles";
import { diasDesde } from "@/lib/seguimiento";
import { enviarCorreoAlCliente } from "@/lib/email";
import { leerTodasLasFilas } from "@/lib/paginacion";
import type { Columna } from "@/lib/excel-parser";

// Recordatorio por correo de las citas de MAÑANA, para cualquier módulo "de
// agenda" (Reservas/citas: Fecha + Hora + Estado, ver esAgenda en lib/agenda.ts)
// que además tenga una columna de Correo cargada -- igual criterio que la
// receta "Enviarle un correo al cliente" (recetas.ts), que ya exige ese mismo
// campo. Por WhatsApp no se puede: Meta no deja que el negocio le escriba
// primero a alguien que nunca le escribió a él (ventana de 24h de WhatsApp
// Business), así que un recordatorio de cita por WhatsApp quedaría bloqueado
// la mayoría de las veces. Mismo patrón de cron que seguimiento-push: secreto
// en el header, "mejor esfuerzo" por dataset/fila para que una falle sin
// tumbar el resto.
//
// "Ya se avisó" se guarda en la propia fila (`_recordatorio_enviado`, clave
// reservada igual que `_excluido_reportes`/`_comprobante_tipo`) en vez de una
// tabla nueva -- no hace falta más que eso para no mandar 2 veces el mismo
// recordatorio si el cron corre de nuevo el mismo día.
export async function GET(req: NextRequest) {
  const secreto = req.headers.get("x-cron-secret") ?? req.nextUrl.searchParams.get("secreto");
  if (!process.env.CRON_SECRET || secreto !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const supabase = crearClienteAdmin();
  const ahora = new Date();

  const { data: datasets, error } = await supabase.from("datasets").select("id, nombre, columnas, empresa_id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let revisados = 0;
  let avisos = 0;
  let datasetsConError = 0;
  const empresasPorNombre = new Map<string, string>();

  for (const d of datasets ?? []) {
    const empresaId = d.empresa_id;
    if (!empresaId) continue;
    const columnas = d.columnas as Columna[];
    if (!esAgenda(columnas)) continue;
    const cCorreo = columnas.find((c) => c.rol === "correo");
    if (!cCorreo) continue; // mismo requisito que la receta de correo al cliente

    const cFecha = columnas.find((c) => c.rol === "fecha")!;
    const cEstado = columnas.find((c) => c.rol === "estado")!;
    const cCliente = columnas.find((c) => c.rol === "cliente") ?? columnas.find((c) => c.key === "cliente");
    const cServicio = columnas.find((c) => esRolProducto(c.rol));
    revisados++;

    try {
      const filas = await leerTodasLasFilas<{ id: string; data: Record<string, unknown> }>((desde, hasta) =>
        supabase.from("records").select("id, data").eq("dataset_id", d.id).is("eliminado_en", null).order("id").range(desde, hasta)
      );

      let nombreEmpresa: string | undefined = empresasPorNombre.get(empresaId);
      if (!nombreEmpresa) {
        const { data: empresa } = await supabase.from("empresas").select("nombre").eq("id", empresaId).single();
        nombreEmpresa = (empresa?.nombre as string | undefined) ?? "tu negocio";
        empresasPorNombre.set(empresaId, nombreEmpresa);
      }
      const nombreEmpresaFinal: string = nombreEmpresa;

      for (const f of filas) {
        if (f.data._recordatorio_enviado) continue;
        if (diasDesde(f.data[cFecha.key], ahora) !== -1) continue; // solo "mañana"
        if (liberaElHorario(f.data[cEstado.key])) continue; // cancelada/no asistió: no tiene sentido recordarla
        const correo = String(f.data[cCorreo.key] ?? "").trim();
        if (!correo) continue;

        const hora = String(f.data.hora ?? "").trim();
        const nombre = cCliente ? String(f.data[cCliente.key] ?? "").trim() : "";
        const servicio = cServicio ? String(f.data[cServicio.key] ?? "").trim() : "";
        const mensaje = `Te recordamos tu cita de mañana${hora ? ` a las ${hora}` : ""}${servicio ? ` para ${servicio}` : ""}.`;

        try {
          await enviarCorreoAlCliente(correo, nombreEmpresaFinal, mensaje);
          await supabase.from("records").update({ data: { ...f.data, _recordatorio_enviado: true } }).eq("id", f.id);
          avisos++;
        } catch (e) {
          console.error(`recordatorio-citas: fallo el correo a ${nombre || correo} (fila ${f.id}):`, e instanceof Error ? e.message : e);
        }
      }
    } catch (e) {
      datasetsConError++;
      console.error(`recordatorio-citas: fallo al leer el dataset ${d.id}:`, e instanceof Error ? e.message : e);
    }
  }

  return NextResponse.json({ datasetsRevisados: revisados, avisos, datasetsConError });
}
