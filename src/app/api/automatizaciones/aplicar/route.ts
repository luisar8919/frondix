import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { plantillaPorClave, aplicarPlantilla } from "@/lib/recetas";
import type { Columna } from "@/lib/excel-parser";
import type { Regla } from "@/lib/reglas";

// Version API de RecetasModulo.tsx -> aplicar() para la app nativa: activa,
// actualiza o desactiva una plantilla de PLANTILLAS_AUTOMATIZACION sobre un
// modulo que YA tiene el campo que la plantilla necesita (si falta el campo,
// ver /api/automatizaciones/activar-con-campo en su lugar).
// Body: { datasetId, clave, valor, activar }
export async function POST(req: NextRequest) {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { datasetId, clave, valor, activar } = await req.json().catch(() => ({}));
  if (typeof datasetId !== "string" || typeof clave !== "string" || typeof activar !== "boolean") {
    return NextResponse.json({ error: "Faltan datos: datasetId, clave, activar" }, { status: 400 });
  }

  const { data: fila, error: errorLeer } = await supabase.from("datasets").select("columnas, reglas").eq("id", datasetId).single();
  if (errorLeer || !fila) return NextResponse.json({ error: "Modulo no encontrado" }, { status: 404 });

  const columnas = fila.columnas as Columna[];
  const reglasActuales = (fila.reglas as Regla[]) ?? [];
  const plantilla = plantillaPorClave(clave);
  const nuevas = aplicarPlantilla(reglasActuales, plantilla, columnas, typeof valor === "string" ? valor : "", activar);

  const { data: actualizadas, error } = await supabase.from("datasets").update({ reglas: nuevas }).eq("id", datasetId).select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!actualizadas?.length) return NextResponse.json({ error: "Solo el dueno o un administrador puede cambiar esto" }, { status: 403 });

  return NextResponse.json({ reglas: nuevas });
}
