import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { plantillaPorClave, aplicarPlantilla } from "@/lib/recetas";
import { planificarCambios, type ColumnaPropuesta } from "@/lib/estructura";
import type { Columna } from "@/lib/excel-parser";
import type { Regla } from "@/lib/reglas";
import type { DatasetResumen } from "@/lib/enlaces";

// Version API de RecetasModulo.tsx -> activarConCampoFaltante() para la app
// nativa: agrega el campo que la plantilla necesita (ej. "Correo electronico")
// y activa la regla en el mismo paso -- 2 escrituras en la tabla, igual que
// hace la web (agregar columna, despues armar+activar la regla + rellenar
// las filas existentes con el valor por defecto).
// Body: { datasetId, clave, valor }
export async function POST(req: NextRequest) {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });

  const { datasetId, clave, valor } = await req.json().catch(() => ({}));
  if (typeof datasetId !== "string" || typeof clave !== "string") {
    return NextResponse.json({ error: "Faltan datos: datasetId, clave" }, { status: 400 });
  }

  const { data: todos, error: errorLeer } = await supabase
    .from("datasets")
    .select("id, nombre, columnas, reglas")
    .eq("empresa_id", sesion.empresaId);
  if (errorLeer) return NextResponse.json({ error: errorLeer.message }, { status: 500 });
  const fila = todos?.find((d) => d.id === datasetId);
  if (!fila) return NextResponse.json({ error: "Modulo no encontrado" }, { status: 404 });

  const columnas = fila.columnas as Columna[];
  const nombre = fila.nombre as string;
  const plantilla = plantillaPorClave(clave);
  const info = plantilla.columnaFaltante?.(columnas, nombre);
  if (!info) return NextResponse.json({ error: "Esta automatizacion no necesita ningun campo nuevo" }, { status: 400 });

  const otras: DatasetResumen[] = (todos ?? [])
    .filter((d) => d.id !== datasetId)
    .map((d) => ({ id: d.id as string, nombre: d.nombre as string, columnas: d.columnas as Columna[] }));
  const propuestas: ColumnaPropuesta[] = [
    ...columnas.map((c) => ({ key: c.key, label: c.label, tipo: c.tipo, rol: c.rol, opcionesFijas: c.opcionesFijas })),
    { label: info.columna.label, tipo: info.columna.tipo, rol: info.columna.rol, opcionesFijas: info.columna.opcionesFijas },
  ];
  const plan = planificarCambios(columnas, propuestas, nombre, datasetId, otras);
  if ("error" in plan) return NextResponse.json({ error: plan.error }, { status: 400 });

  const colNueva = plan.columnas.find((c) => !columnas.some((viejo) => viejo.key === c.key));
  if (!colNueva) return NextResponse.json({ error: "No se encontro el campo recien creado" }, { status: 500 });

  const reglasActuales = (fila.reglas as Regla[]) ?? [];
  const nuevasReglas = aplicarPlantilla(reglasActuales, plantilla, plan.columnas, typeof valor === "string" ? valor : plantilla.valorPorDefecto, true);

  const { error: errorGuardar } = await supabase.from("datasets").update({ columnas: plan.columnas, reglas: nuevasReglas }).eq("id", datasetId);
  if (errorGuardar) return NextResponse.json({ error: errorGuardar.message }, { status: 500 });

  const { error: errorRpc } = await supabase.rpc("rellenar_campo_nuevo", { p_dataset: datasetId, p_key: colNueva.key, p_valor: info.valorDefecto });
  if (errorRpc) {
    return NextResponse.json({
      error: `El campo y la regla se guardaron, pero no se pudieron rellenar los registros existentes: ${errorRpc.message}`,
      columnas: plan.columnas,
      reglas: nuevasReglas,
    }, { status: 207 });
  }

  return NextResponse.json({ columnas: plan.columnas, reglas: nuevasReglas, campoNuevo: colNueva.label });
}
