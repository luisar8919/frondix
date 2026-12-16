import { NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { INTERFACES_DISPONIBLES } from "@/lib/interfaces";
import type { Columna } from "@/lib/excel-parser";

// Version GET de /dashboard/interfaces (la pagina web resuelve esto con 2
// queries directas a Supabase desde el navegador, ver InterfacesPage) -- la
// app nativa necesita un REST real. Misma logica (aplica/desactivadas),
// solo expuesta como JSON en vez de calculada client-side.
export async function GET() {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });

  const [{ data: datasetsCrudos }, { data: empresa }] = await Promise.all([
    supabase.from("datasets").select("nombre, columnas").eq("empresa_id", sesion.empresaId),
    supabase.from("empresas").select("interfaces_desactivadas").eq("id", sesion.empresaId).single(),
  ]);
  const datasets = (datasetsCrudos ?? []).map((d) => ({ nombre: d.nombre as string, columnas: d.columnas as Columna[] }));
  const desactivadas = new Set((empresa?.interfaces_desactivadas as string[] | null) ?? []);

  return NextResponse.json({
    interfaces: INTERFACES_DISPONIBLES.map((i) => ({
      key: i.key,
      label: i.label,
      aplica: i.aplica(datasets),
      activa: !desactivadas.has(i.key),
      noAplicaTexto: i.noAplicaTexto,
    })),
  });
}
