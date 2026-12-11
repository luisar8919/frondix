import type { SupabaseClient } from "@supabase/supabase-js";
import type { Columna } from "@/lib/excel-parser";
import { leerTodasLasFilas } from "@/lib/paginacion";
import { normalizar } from "@/lib/roles";

// Reclasifica el Estado de un módulo con ciclo de vida por fecha (Membresías,
// Alquileres, Matrículas, Equipos prestados: Activa/Vencida/Cancelada o
// similar) según su columna "Fecha de vencimiento". La usa tanto el cron
// diario (/api/cron/vencimientos-push) como la carga de Excel (justo después
// de crear o acoplar un módulo), para que un registro recién cargado ya
// muestre el estado correcto sin esperar al cron del día siguiente.
//
// No-op si el módulo no tiene las 2 columnas que necesita, o si el Estado no
// tiene ninguna opción que suene a "vencida". Cualquier estado que no sea ni
// el activo ni el vencido (Cancelada, Devuelto, Finalizada...) es una
// decisión manual y nunca se revierte.
export async function reclasificarEstadosPorVencimiento(
  supabase: SupabaseClient,
  datasetId: string,
  columnas: Columna[]
): Promise<number> {
  const cVencimiento = columnas.find((c) => c.rol === "fecha_vencimiento");
  const cEstado = columnas.find((c) => c.rol === "estado" && (c.opcionesFijas?.length ?? 0) > 0);
  if (!cVencimiento || !cEstado) return 0;

  const opcionVencida = cEstado.opcionesFijas?.find((o) => /venc/.test(normalizar(o)));
  const opcionCancelada = cEstado.opcionesFijas?.find((o) => /cancel/.test(normalizar(o)));
  const opcionActiva = cEstado.opcionesFijas?.find((o) => o !== opcionVencida && o !== opcionCancelada);
  if (!opcionVencida || !opcionActiva) return 0;

  const ahora = new Date();
  const filas = await leerTodasLasFilas<{ id: string; data: Record<string, unknown> }>((desde, hasta) =>
    supabase.from("records").select("id, data").eq("dataset_id", datasetId).is("eliminado_en", null).order("id").range(desde, hasta)
  );

  let reclasificados = 0;
  for (const r of filas) {
    const fechaRaw = r.data[cVencimiento.key];
    if (!fechaRaw) continue;
    const f = new Date(String(fechaRaw));
    if (isNaN(f.getTime())) continue;
    const dias = Math.round((f.getTime() - ahora.getTime()) / 86400000);

    const estadoActual = r.data[cEstado.key];
    const esTerminalManual = !!estadoActual && estadoActual !== opcionActiva && estadoActual !== opcionVencida;
    if (esTerminalManual) continue;

    const deseado = dias < 0 ? opcionVencida : opcionActiva;
    if (estadoActual !== deseado) {
      await supabase.from("records").update({ data: { ...r.data, [cEstado.key]: deseado } }).eq("id", r.id);
      reclasificados++;
    }
  }
  return reclasificados;
}
