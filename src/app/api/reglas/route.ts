import { NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { rolRestringido, rolEnEmpresa } from "@/lib/permisos";
import { infoAjustarStock } from "@/lib/stock";
import { claveValida } from "@/lib/enlaces";
import type { Columna } from "@/lib/excel-parser";
import type { Regla } from "@/lib/reglas";

// Todos los módulos de la empresa que tienen algo que mostrar en la pantalla
// de Reglas: al menos UN campo ya mapeado (cualquier rol, no solo "Estado" --
// Monto, Cantidad, Stock mínimo, el que sea sirve de condición ahora) para
// armar condiciones nuevas, o ya tienen al menos una regla guardada (ej.
// "ajustar_stock", que no depende de ningún campo mapeado). El resto de
// módulos (sin ningún significado marcado) no aparece acá.
export async function GET() {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });
  if (rolRestringido(rolEnEmpresa(sesion.empresas, sesion.empresaId))) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }

  const { data: datasets, error } = await supabase
    .from("datasets")
    .select("id, nombre, columnas, reglas")
    .eq("empresa_id", sesion.empresaId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const todos = (datasets ?? []).map((d) => ({ id: d.id as string, nombre: d.nombre as string, columnas: d.columnas as Columna[] }));

  // Candidatos para "Sumar/fijar un campo enlazado" (generaliza ajustar_stock
  // a cualquier campo de cualquier módulo enlazado, ej. sumar 1 a "Visitas"
  // en Clientes por cada venta, o fijar "Último estado" en el Pedido
  // enlazado): por cada columna de ESTE módulo que tenga un enlace, los
  // campos de texto o número del dataset al que apunta -- "sumar" solo tiene
  // sentido si el objetivo es numérico (la UI lo restringe con tipoObjetivo).
  function candidatosSumarCampo(columnas: Columna[]) {
    const candidatos: {
      columnaEnlaceKey: string; columnaEnlaceLabel: string; columnaObjetivoKey: string; columnaObjetivoLabel: string;
      datasetObjetivoNombre: string; tipoObjetivo: "numero" | "texto"; opcionesObjetivo: string[] | null;
    }[] = [];
    for (const c of columnas) {
      if (!c.enlace || !claveValida(c.enlace.columnaKey)) continue;
      const destino = todos.find((d) => d.id === c.enlace!.datasetId);
      if (!destino) continue;
      for (const objetivo of destino.columnas) {
        if (objetivo.tipo !== "numero" && objetivo.tipo !== "texto") continue;
        candidatos.push({
          columnaEnlaceKey: c.key,
          columnaEnlaceLabel: c.label,
          columnaObjetivoKey: objetivo.key,
          columnaObjetivoLabel: objetivo.label,
          datasetObjetivoNombre: destino.nombre,
          tipoObjetivo: objetivo.tipo,
          opcionesObjetivo: objetivo.opcionesFijas ?? null,
        });
      }
    }
    return candidatos;
  }

  const modulos = (datasets ?? [])
    .map((d) => ({
      datasetId: d.id as string,
      nombre: d.nombre as string,
      columnas: d.columnas as Columna[],
      reglas: (d.reglas as Regla[]) ?? [],
      ajustarStockInfo: infoAjustarStock(d.columnas as Columna[], d.nombre as string, todos),
      hayCorreo: (d.columnas as Columna[]).some((c) => c.rol === "correo"),
      hayCliente: (d.columnas as Columna[]).some((c) => c.rol === "cliente"),
      candidatosSumarCampo: candidatosSumarCampo(d.columnas as Columna[]),
    }))
    .filter((m) => m.reglas.length > 0 || m.columnas.some((c) => c.rol !== null) || m.ajustarStockInfo);

  return NextResponse.json({ modulos });
}
