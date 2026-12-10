import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { generarDatosMuestra } from "@/lib/datosMuestra";
import { insertarRegistros } from "@/lib/insertar";
import type { Columna } from "@/lib/excel-parser";

// Llenado "No tengo un Excel, muéstrame cómo funciona" del onboarding (ver
// /dashboard/modulos/nuevo): los módulos ya se crearon vacíos, acá solo se
// les agregan filas de muestra genéricas -- RLS exige ser miembro de la
// empresa de cada dataset, igual que el resto de /api/datasets.
export async function POST(req: NextRequest) {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { datasetIds } = await req.json();
  if (!Array.isArray(datasetIds) || datasetIds.some((id) => typeof id !== "string") || datasetIds.length === 0) {
    return NextResponse.json({ error: "Falta datasetIds" }, { status: 400 });
  }

  const { data: datasets, error } = await supabase.from("datasets").select("id, columnas").in("id", datasetIds);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  for (const d of datasets ?? []) {
    const errorInsertar = await insertarRegistros(supabase, d.id, generarDatosMuestra(d.columnas as Columna[]));
    if (errorInsertar) return NextResponse.json({ error: errorInsertar }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
