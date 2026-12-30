import type { SupabaseClient } from "@supabase/supabase-js";
import { claveValida } from "./enlaces.ts";
import type { Columna } from "./excel-parser.ts";
import { tipoModulo, esRolProducto } from "./roles.ts";
import { tieneSuscripcionActiva } from "./suscripcion.ts";

export interface VentaPrometida {
  datasetId: string;
  datasetNombre: string;
  recordId: string;
  producto: string | null;
  cliente: string | null;
  fecha: string | null;
}

const columnaConRol = (columnas: Columna[], rol: string) => columnas.find((c) => c.rol === rol && claveValida(c.key));

// Ventas registradas sin stock/insumos suficientes -- el flag _venta_prometida
// lo pone ajustarStockDesdeRegistro (ver lib/stock.ts) al crear/editar la
// venta, esto solo lo lista. Mismo patrón que cuentasPorCobrar: una alerta
// persistente en el dashboard hasta que se resuelva (ver /api/ventas-prometidas,
// PATCH) o se vuelva a editar la venta con stock suficiente.
export async function ventasPrometidas(supabase: SupabaseClient, empresaId: string): Promise<VentaPrometida[]> {
  const { data: datasets, error } = await supabase.from("datasets").select("id, nombre, columnas, plantilla").eq("empresa_id", empresaId);
  if (error) throw new Error(error.message);
  const planActivo = await tieneSuscripcionActiva(supabase, empresaId);

  const resultado: VentaPrometida[] = [];
  for (const d of datasets ?? []) {
    if (d.plantilla !== null && !planActivo) continue; // módulo adicional bloqueado
    const columnas = d.columnas as Columna[];
    if (tipoModulo(columnas.map((c) => c.rol), d.nombre) !== "ventas") continue;

    const cProducto = columnas.find((c) => esRolProducto(c.rol));
    const cCliente = columnaConRol(columnas, "cliente");
    const cFecha = columnas.find((c) => c.rol === "fecha" && c.tipo === "fecha" && claveValida(c.key));

    const seleccion = ["id", cProducto && `producto:data->>${cProducto.key}`, cCliente && `cliente:data->>${cCliente.key}`, cFecha && `fecha:data->>${cFecha.key}`]
      .filter(Boolean).join(", ");
    const { data: records, error: errorRecords } = await supabase
      .from("records")
      .select(seleccion)
      .eq("dataset_id", d.id)
      .eq("data->>_venta_prometida", "true");
    if (errorRecords) throw new Error(errorRecords.message);

    for (const r of (records ?? []) as unknown as { id: string; producto?: string | null; cliente?: string | null; fecha?: string | null }[]) {
      resultado.push({ datasetId: d.id, datasetNombre: d.nombre, recordId: r.id, producto: r.producto ?? null, cliente: r.cliente ?? null, fecha: r.fecha ?? null });
    }
  }
  return resultado;
}

// Marca la venta como resuelta (ya se le entregó al cliente) -- borra el flag
// sin tocar el resto de los datos de la fila.
export async function resolverVentaPrometida(supabase: SupabaseClient, datasetId: string, recordId: string): Promise<void> {
  const { data: fila, error } = await supabase.from("records").select("data").eq("id", recordId).eq("dataset_id", datasetId).single();
  if (error) throw new Error(error.message);
  const datos = { ...(fila.data as Record<string, unknown>) };
  delete datos._venta_prometida;
  const { error: errorUpdate } = await supabase.from("records").update({ data: datos }).eq("id", recordId);
  if (errorUpdate) throw new Error(errorUpdate.message);
}
