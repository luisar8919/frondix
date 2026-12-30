import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { crearClienteServidor } from "@/lib/supabase/server";
import { validarEnlaces } from "@/lib/dependientes";
import { claveValida } from "@/lib/enlaces";
import { registrarAjusteManual, stockAlcanzaParaVenta } from "@/lib/stock";
import { aplicarReglasDesdeRegistro } from "@/lib/reglasAplicar";
import type { Regla } from "@/lib/reglas";
import { validarCamposRegistro, tipoModulo, esRolProducto } from "@/lib/roles";
import { encontrarChoqueAgenda } from "@/lib/agenda";
import { datasetBloqueado } from "@/lib/limites";
import { rolRestringido } from "@/lib/permisos";
import type { Columna } from "@/lib/excel-parser";

// Si el valor de una columna de Cliente/Proveedor enlazada no existe todavía en
// la tabla maestra, se crea ahí mismo (en vez de rechazar el registro como con
// cualquier otro enlace): es justo el punto donde se conoce a un cliente o
// proveedor nuevo por primera vez. Lo mismo para Producto cuando lo enlazado
// "parece" un Stock (trae columna "cantidad"): vender o comprar un producto
// nunca antes visto lo da de alta ahí en vez de rechazar el registro. El
// resto de enlaces se quedan estrictos, ahí sí hace falta que el valor ya exista.
async function autoCrearEnlazadosFaltantes(supabase: SupabaseClient, columnas: Columna[], datos: Record<string, unknown>) {
  for (const c of columnas) {
    if (!c.enlace) continue;
    if (c.rol !== "cliente" && c.rol !== "proveedor" && !esRolProducto(c.rol)) continue;
    const valor = datos[c.key];
    if (valor === null || valor === undefined || valor === "") continue;
    if (!claveValida(c.enlace.columnaKey)) continue;

    if (esRolProducto(c.rol)) {
      const { data: destino } = await supabase.from("datasets").select("columnas").eq("id", c.enlace.datasetId).single();
      if (!(destino?.columnas as Columna[] | undefined)?.some((x) => x.key === "cantidad")) continue; // no es un Stock, se queda estricto
    }

    const { count } = await supabase
      .from("records")
      .select("id", { count: "exact", head: true })
      .eq("dataset_id", c.enlace.datasetId)
      .eq(`data->>${c.enlace.columnaKey}`, String(valor));
    if (!count) {
      const datosNuevo: Record<string, unknown> = { [c.enlace.columnaKey]: String(valor) };
      if (esRolProducto(c.rol)) datosNuevo.cantidad = 0;
      await supabase.from("records").insert({ dataset_id: c.enlace.datasetId, data: datosNuevo });
    }
  }
}

// RLS ya garantiza que un usuario solo ve/crea records de datasets
// de una empresa donde es miembro — no hace falta chequearlo a mano aquí.

// Supabase corta cada respuesta en 1000 filas: para tablas más grandes hay que
// pedirlas por páginas. Aquí se pide de a `limite` (máx. 1000) y se devuelve el total.
const MAX_PAGINA = 1000;

// Sin sesión, la base niega la ejecución de las funciones de acceso (código 42501):
// eso es "no autenticado", no un error interno del servidor.
function respuestaError(error: { code?: string; message: string }) {
  return error.code === "42501"
    ? NextResponse.json({ error: "No autenticado" }, { status: 401 })
    : NextResponse.json({ error: error.message }, { status: 500 });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ datasetId: string }> }) {
  const { datasetId } = await params;
  const supabase = await crearClienteServidor();

  // Un vendedor no ve el contenido de un módulo de Compras (costos, proveedores):
  // su rol es solo registrar ventas y consultar stock. Se chequea en TODAS las
  // páginas (no solo la primera), para que paginar no se salte el bloqueo.
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data: dsPermiso } = await supabase.from("datasets").select("empresa_id, columnas, nombre, plantilla").eq("id", datasetId).single();
    if (dsPermiso) {
      if (await datasetBloqueado(supabase, dsPermiso)) {
        return NextResponse.json({ error: "Este módulo es parte de la prueba gratis o el plan pago. Actívalo para seguir usándolo.", bloqueado: true }, { status: 402 });
      }
      const { data: miMembresia } = await supabase.from("miembros").select("rol").eq("empresa_id", dsPermiso.empresa_id).eq("user_id", user.id).single();
      if (rolRestringido(miMembresia?.rol) && tipoModulo((dsPermiso.columnas as Columna[]).map((c) => c.rol), dsPermiso.nombre) === "compras") {
        return NextResponse.json({ error: "Tu rol no tiene acceso a este módulo" }, { status: 403 });
      }
    }
  }

  const q = req.nextUrl.searchParams;
  const desde = Math.max(0, parseInt(q.get("desde") ?? "0", 10) || 0);
  const limite = Math.min(MAX_PAGINA, Math.max(1, parseInt(q.get("limite") ?? String(MAX_PAGINA), 10) || MAX_PAGINA));
  // ?papelera=1 pide los registros en la papelera (eliminado_en no nulo) en vez
  // de los vivos -- misma paginación, un solo endpoint, ver /dashboard/[datasetId]/papelera.
  const papelera = q.get("papelera") === "1";

  // "id" desempata registros creados en el mismo instante (una importación los crea juntos);
  // sin eso, una página podría repetir o saltarse filas.
  let consulta = supabase
    .from("records")
    .select("id, data, sustento, created_at, updated_at, updated_by, eliminado_en", { count: "exact" })
    .eq("dataset_id", datasetId);
  consulta = papelera ? consulta.not("eliminado_en", "is", null) : consulta.is("eliminado_en", null);
  const { data: records, count, error } = await consulta
    .order("created_at", { ascending: false })
    .order("id")
    .range(desde, desde + limite - 1);
  if (error) return respuestaError(error);

  // La primera página trae además los datos de la tabla y las demás tablas de la empresa
  // (para poder mostrar y editar los enlaces entre tablas).
  if (desde > 0) return NextResponse.json({ records, total: count ?? 0 });

  const { data: datasetsConMesas, error: errorConMesas } = await supabase
    .from("datasets")
    .select("id, nombre, columnas, incluye_igv, moneda, plantilla, reglas, usa_mesas")
    .order("created_at", { ascending: false });
  // "usa_mesas" (migración 48) todavía no corrida en esta base: se sigue sin
  // ese campo (queda undefined/false, "Usar mesas" simplemente no aparece)
  // en vez de romper la carga de TODOS los módulos de la empresa.
  let datasets = datasetsConMesas;
  let errorDatasets = errorConMesas;
  if (errorConMesas && (errorConMesas.code === "42703" || errorConMesas.code === "PGRST204")) {
    const { data: sinMesas, error: errorSinMesas } = await supabase
      .from("datasets")
      .select("id, nombre, columnas, incluye_igv, moneda, plantilla, reglas")
      .order("created_at", { ascending: false });
    datasets = sinMesas?.map((d) => ({ ...d, usa_mesas: false })) ?? null;
    errorDatasets = errorSinMesas;
  }
  if (errorDatasets) return respuestaError(errorDatasets);

  const dataset = (datasets ?? []).find((d) => d.id === datasetId);
  if (!dataset) return NextResponse.json({ error: "Dataset no encontrado" }, { status: 404 });

  return NextResponse.json({ dataset, otras: (datasets ?? []).filter((d) => d.id !== datasetId), records, total: count ?? 0 });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ datasetId: string }> }) {
  const { datasetId } = await params;
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  const cuerpoCompleto = await req.json();

  if (!cuerpoCompleto || typeof cuerpoCompleto !== "object") {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }
  // `sustento` es un campo top-level aparte, igual que ya lo es en el PATCH de
  // [recordId] -- así el Punto de Venta puede justificar un descuento (o
  // cualquier otro dato de respaldo) desde la creación misma, sin un segundo
  // viaje al servidor solo para eso.
  const { sustento, ...body } = cuerpoCompleto as { sustento?: unknown; [k: string]: unknown };

  // Si una columna está enlazada a otra tabla, el valor debe existir allí.
  const { data: dataset, error: errorDataset } = await supabase.from("datasets").select("empresa_id, columnas, nombre, plantilla, reglas").eq("id", datasetId).single();
  if (errorDataset?.code === "42501") return respuestaError(errorDataset);
  if (!dataset) return NextResponse.json({ error: "Dataset no encontrado" }, { status: 404 });
  if (await datasetBloqueado(supabase, dataset)) {
    return NextResponse.json({ error: "Este módulo es parte de la prueba gratis o el plan pago. Actívalo para seguir usándolo.", bloqueado: true }, { status: 402 });
  }
  const columnas = dataset.columnas as Columna[];

  if (user && tipoModulo(columnas.map((c) => c.rol), dataset.nombre) === "compras") {
    const { data: miMembresia } = await supabase.from("miembros").select("rol").eq("empresa_id", dataset.empresa_id).eq("user_id", user.id).single();
    if (rolRestringido(miMembresia?.rol)) return NextResponse.json({ error: "Tu rol no tiene acceso a este módulo" }, { status: 403 });
  }

  const faltaCampo = validarCamposRegistro(columnas, body, dataset.nombre);
  if (faltaCampo) return NextResponse.json({ error: faltaCampo }, { status: 422 });

  // Mejor esfuerzo: si esto falla (ej. un blip de red), no debe tumbar todo el
  // registro -- validarEnlaces de abajo igual va a rechazar con un error claro
  // si de verdad faltó crear algo, en vez de un 500 genérico acá.
  try {
    await autoCrearEnlazadosFaltantes(supabase, columnas, body);
  } catch {
    // sigue abajo
  }

  const fallo = await validarEnlaces(supabase, columnas, body);
  if (fallo) return NextResponse.json({ error: fallo }, { status: 422 });

  const choqueAgenda = await encontrarChoqueAgenda(supabase, datasetId, columnas, body);
  if (choqueAgenda) return NextResponse.json({ error: choqueAgenda }, { status: 422 });

  // Único chequeo de reglas que puede IMPEDIR que el registro se cree (el
  // resto de reglasAplicar.ts corre después del insert, "mejor esfuerzo") --
  // ver permitirSinStock en reglas.ts. Sin esta regla activa, o con
  // permitirSinStock, la venta se guarda igual (comportamiento de siempre).
  const reglaStock = ((dataset.reglas as Regla[]) ?? []).find((r) => r.activa && r.accion.tipo === "ajustar_stock");
  if (reglaStock && reglaStock.accion.tipo === "ajustar_stock" && !reglaStock.accion.permitirSinStock) {
    const faltante = await stockAlcanzaParaVenta(supabase, dataset.empresa_id, columnas, body);
    if (faltante) return NextResponse.json({ error: faltante }, { status: 422 });
  }

  const { data, error } = await supabase
    .from("records")
    .insert({
      dataset_id: datasetId,
      data: body,
      updated_by: user?.email ?? null,
      sustento: typeof sustento === "string" ? sustento.trim().slice(0, 2000) || null : null,
    })
    .select()
    .single();

  if (error) return respuestaError(error);

  // Reglas (incluye el ajuste de Stock, ver reglas.ts) "mejor esfuerzo": si
  // algo falla acá, el registro ya quedó bien guardado (lo importante), no
  // vale la pena fallar toda la petición por un efecto automático que el
  // usuario puede corregir a mano.
  try {
    await aplicarReglasDesdeRegistro(supabase, dataset.empresa_id, datasetId, data?.id ?? null, columnas, (dataset.reglas as Regla[]) ?? [], body, undefined, user?.id ?? null);
    // Si ESTE módulo es el propio Stock (alta manual de un producto, no vía
    // venta/compra), queda como "ajuste" en el Kardex -- ver registrarAjusteManual.
    await registrarAjusteManual(supabase, dataset.empresa_id, datasetId, columnas, null, body, user?.id ?? null);
  } catch {
    // silencioso a propósito, ver comentario de arriba
  }

  return NextResponse.json({ record: data });
}
