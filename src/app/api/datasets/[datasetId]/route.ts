import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { planEliminarTabla, planificarCambios, type ColumnaPropuesta } from "@/lib/estructura";
import type { DatasetResumen } from "@/lib/enlaces";
import type { Regla } from "@/lib/reglas";
import type { SupabaseClient } from "@supabase/supabase-js";

// Editar la estructura de una tabla (nombre, campos) o eliminarla. Solo dueño/admin: la regla
// de la base no deja actualizar ni borrar a otros. Si el cambio afecta enlaces con otras
// tablas, la primera llamada responde 409 con `advertencias` y hay que reenviar con `confirmar: true`.
type Ctx = { params: Promise<{ datasetId: string }> };

async function cargar(ctx: Ctx) {
  const { datasetId } = await ctx.params;
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "No autenticado" }, { status: 401 }) };
  // "usa_mesas" (migración 48): si todavía no se corrió, se sigue sin ese
  // campo (el checkbox de EditarTabla no persiste, pero nada más se rompe)
  // en vez de tirar abajo la carga/edición de CUALQUIER módulo.
  let usaMesasColumnaExiste = true;
  let { data: todas } = await supabase.from("datasets").select("id, nombre, columnas, incluye_igv, moneda, reglas, usa_mesas");
  if (!todas) {
    usaMesasColumnaExiste = false;
    ({ data: todas } = await supabase.from("datasets").select("id, nombre, columnas, incluye_igv, moneda, reglas"));
  }
  const fila = (todas ?? []).find((d) => d.id === datasetId);
  if (!fila) return { error: NextResponse.json({ error: "Tabla no encontrada" }, { status: 404 }) };
  const actual = fila as DatasetResumen;
  return {
    supabase, datasetId, actual, usaMesasColumnaExiste,
    incluyeIgvActual: !!fila.incluye_igv,
    monedaActual: fila.moneda ?? "PEN",
    usaMesasActual: !!(fila as { usa_mesas?: boolean }).usa_mesas,
    reglasActual: (fila.reglas as Regla[]) ?? [],
    otras: (todas ?? []).filter((d) => d.id !== datasetId) as DatasetResumen[],
  };
}

const SOLO_ADMIN = "Solo el dueño o un administrador puede modificar la estructura de las tablas";

// Quita el enlace de columnas de OTRAS tablas que apuntaban a lo que se borró.
// Mejor esfuerzo: se llama DESPUÉS de que el cambio principal (renombrar/borrar)
// ya se guardó -- si esto falla a mitad de camino, no vale la pena devolver un
// 500 genérico por una limpieza secundaria cuando lo importante ya quedó bien.
async function romperEnlaces(supabase: SupabaseClient, otras: DatasetResumen[], rotos: { datasetId: string; columnaKey: string }[]) {
  try {
    for (const id of new Set(rotos.map((r) => r.datasetId))) {
      const claves = new Set(rotos.filter((r) => r.datasetId === id).map((r) => r.columnaKey));
      const d = otras.find((x) => x.id === id)!;
      const columnas = d.columnas.map((c) => (claves.has(c.key) ? { ...c, enlace: null } : c));
      await supabase.from("datasets").update({ columnas }).eq("id", id);
    }
  } catch {
    // ver comentario de arriba
  }
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const c = await cargar(ctx);
  if ("error" in c) return c.error;
  const { supabase, datasetId, actual, incluyeIgvActual, monedaActual, usaMesasActual, usaMesasColumnaExiste, reglasActual, otras } = c;

  const { nombre, columnas, incluyeIgv, moneda, usaMesas, reglas, confirmar, rellenarCampo } = (await req.json().catch(() => ({}))) as {
    nombre?: string;
    columnas?: ColumnaPropuesta[];
    incluyeIgv?: boolean;
    moneda?: string;
    usaMesas?: boolean;
    reglas?: Regla[];
    confirmar?: boolean;
    // Catálogo de automatizaciones ("columnaFaltante", recetas.ts): al activar
    // una automatización que necesitaba un campo que el módulo no tenía, el
    // campo ya viene en `columnas` -- esto solo rellena las filas YA
    // EXISTENTES con un valor por defecto, para que no queden vacías/undefined.
    rellenarCampo?: { key: string; valor: string | number };
  };

  const nombreFinal = (nombre ?? actual.nombre).trim();
  if (!nombreFinal || nombreFinal.length > 120) {
    return NextResponse.json({ error: "El nombre de la tabla debe tener entre 1 y 120 letras." }, { status: 400 });
  }

  let plan = { columnas: actual.columnas, eliminadas: [] as string[], enlacesARomper: [] as { datasetId: string; columnaKey: string }[], advertencias: [] as string[] };
  if (columnas) {
    const r = planificarCambios(actual.columnas, columnas, nombreFinal, datasetId, otras);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    plan = r;
  }
  if (plan.advertencias.length && !confirmar) return NextResponse.json({ advertencias: plan.advertencias }, { status: 409 });

  const { data: actualizadas, error } = await supabase
    .from("datasets")
    .update({
      nombre: nombreFinal, columnas: plan.columnas, incluye_igv: incluyeIgv ?? incluyeIgvActual, moneda: moneda ?? monedaActual,
      reglas: reglas ?? reglasActual,
      // Si la migración 48 todavía no corrió, ni se intenta escribir esta
      // columna -- "Usar mesas" simplemente no se guarda, el resto del
      // guardado (nombre/campos/IGV/moneda/reglas) sigue andando igual.
      ...(usaMesasColumnaExiste ? { usa_mesas: usaMesas ?? usaMesasActual } : {}),
    })
    .eq("id", datasetId)
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!actualizadas?.length) return NextResponse.json({ error: SOLO_ADMIN }, { status: 403 });

  await romperEnlaces(supabase, otras, plan.enlacesARomper);
  for (const key of plan.eliminadas) {
    const { error: e } = await supabase.rpc("quitar_columna", { p_dataset: datasetId, p_key: key });
    if (e) {
      return NextResponse.json(
        { error: `La estructura se guardó, pero no se pudieron borrar los datos del campo quitado (¿falta ejecutar la migración 04?): ${e.message}` },
        { status: 500 }
      );
    }
  }
  if (rellenarCampo) {
    const { error: e } = await supabase.rpc("rellenar_campo_nuevo", { p_dataset: datasetId, p_key: rellenarCampo.key, p_valor: rellenarCampo.valor });
    if (e) {
      return NextResponse.json(
        { error: `La estructura se guardó, pero no se pudo rellenar el campo nuevo en los registros existentes (¿falta ejecutar la migración 47?): ${e.message}` },
        { status: 500 }
      );
    }
  }
  return NextResponse.json({
    nombre: nombreFinal, columnas: plan.columnas, incluyeIgv: incluyeIgv ?? incluyeIgvActual, moneda: moneda ?? monedaActual,
    usaMesas: usaMesasColumnaExiste ? usaMesas ?? usaMesasActual : false,
    reglas: reglas ?? reglasActual,
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const c = await cargar(ctx);
  if ("error" in c) return c.error;
  const { supabase, datasetId, actual, otras } = c;

  const { confirmar } = await req.json().catch(() => ({}));
  const plan = planEliminarTabla(datasetId, actual.nombre, otras);
  if (!confirmar) return NextResponse.json({ advertencias: plan.advertencias }, { status: 409 });

  const { data: borradas, error } = await supabase.from("datasets").delete().eq("id", datasetId).select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!borradas?.length) return NextResponse.json({ error: SOLO_ADMIN }, { status: 403 });

  await romperEnlaces(supabase, otras, plan.enlacesARomper);
  return NextResponse.json({ ok: true });
}
