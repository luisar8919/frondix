import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { claveValida } from "./enlaces.ts";
import { totalesPorMes, topPor, topPorMargen, sumaMonto, flujoCaja, progresoMetas, promedioDiarioPorProducto, fechasDistintas, variacionMensual } from "./reportes.ts";
import { tipoModulo, esRolProducto, type TipoModulo } from "./roles.ts";
import { tieneSuscripcionActiva } from "./suscripcion.ts";
import { esStock } from "./stock.ts";
import type { Columna } from "./excel-parser.ts";
import { leerTodasLasFilas } from "./paginacion.ts";

// Mismo patrón que /api/seguimiento: pide solo las columnas necesarias, paginado.
// `claves` es alias -> key de columna; el alias puede ser cualquier string (se usa
// tanto con los alias fijos f/m/p/c/co como con keys de columnas libres).
async function leerFilas(supabase: SupabaseClient, datasetId: string, claves: Record<string, string>) {
  const seleccion = Object.entries(claves).map(([alias, clave]) => `${alias}:data->>${clave}`).join(",");
  return leerTodasLasFilas<Record<string, string | null>>((desde, hasta) =>
    supabase.from("records").select(seleccion).eq("dataset_id", datasetId).order("id").range(desde, hasta)
  );
}

const columnaConRol = (columnas: Columna[], rol: string) => columnas.find((c) => c.rol === rol && claveValida(c.key));

export interface ModuloReporte {
  datasetId: string;
  nombre: string;
  tipo: TipoModulo;
  plantillas: string[];
  totalesPorMes: ReturnType<typeof totalesPorMes> | null;
  variacionMensual: ReturnType<typeof variacionMensual> | null;
  topProducto: ReturnType<typeof topPor> | null;
  promedioDiarioProducto: ReturnType<typeof promedioDiarioPorProducto> | null;
  topCliente: ReturnType<typeof topPor> | null;
  topProveedor: ReturnType<typeof topPor> | null;
  porCategoria: ReturnType<typeof topPor> | null;
  topMargenProducto: ReturnType<typeof topPorMargen> | null;
  sumaTotal: number | null;
  sumaGastos: number | null;
  flujoCaja: ReturnType<typeof flujoCaja> | null;
  metas: (ReturnType<typeof progresoMetas>[number] & { id: string })[] | null;
}

// Reportes prehechos: para cada módulo con roles marcados, arma solo lo que aplica
// (total por mes si hay Monto+Fecha; top 5 si hay Producto o Cliente). Sin configurar
// nada. Extraído de /api/reportes para que /api/highlights pueda armar el mismo
// resumen (y mandárselo a la IA) sin repetir las consultas ni la lógica.
export async function calcularModulosReporte(supabase: SupabaseClient, empresaId: string): Promise<ModuloReporte[]> {
  const { data: datasets, error: errorDatasets } = await supabase
    .from("datasets")
    .select("id, nombre, columnas, incluye_igv, plantilla")
    .eq("empresa_id", empresaId)
    .order("created_at", { ascending: false });
  if (errorDatasets) throw new Error(errorDatasets.message);
  const planActivo = await tieneSuscripcionActiva(supabase, empresaId);

  const ahora = new Date();
  const modulos: ModuloReporte[] = [];

  for (const d of datasets ?? []) {
    if (d.plantilla !== null && !planActivo) continue; // módulo adicional bloqueado
    const columnas = d.columnas as Columna[];
    const cFecha = columnas.find((c) => c.rol === "fecha" && c.tipo === "fecha" && claveValida(c.key));
    const cMonto = columnaConRol(columnas, "monto");
    const cCosto = columnaConRol(columnas, "costo");
    const cProducto = columnas.find((c) => esRolProducto(c.rol) && claveValida(c.key));
    const cCantidad = columnaConRol(columnas, "cantidad");
    const cCliente = columnaConRol(columnas, "cliente");
    const cProveedor = columnaConRol(columnas, "proveedor");
    const cGastos = columnaConRol(columnas, "gastos");
    // Genérico para cualquier rubro (no solo videojuegos): cualquier módulo con una
    // columna marcada como rol "categoria" + Monto arma su propia composición por
    // categoría -- el pastel de Inicio solo suma lo que cada negocio ya clasificó.
    const cCategoria = columnaConRol(columnas, "categoria");

    const conTotales = !!(cFecha && cMonto);
    const conTopProducto = !!cProducto;
    const conPromedioDiario = !!(cFecha && cProducto);
    const conTopCliente = !!cCliente;
    const conTopProveedor = !!cProveedor;
    const conCategoria = !!(cCategoria && cMonto);
    const conFlujoCaja = !!(cMonto && cCosto);
    // Margen por producto: mismo requisito que flujoCaja (Monto+Costo), además de
    // Producto -- sin eso no hay por qué agrupar el margen.
    const conMargenProducto = conFlujoCaja && conTopProducto;
    const conSumaTotal = !!cMonto && !conTotales && !conFlujoCaja;
    const conGastos = !!cGastos;
    if (!conTotales && !conTopProducto && !conTopCliente && !conTopProveedor && !conSumaTotal && !conFlujoCaja && !conGastos && !conCategoria) continue;

    // `excl` siempre se pide (barato, una columna más) y se filtra en JS, no en el
    // SQL: un filtro `neq` de Postgres sobre un valor NULL/ausente da UNKNOWN, no
    // true, y hubiera excluido por error TODAS las filas sin el flag en vez de
    // solo las que de verdad lo tienen en "true" (ver aplicarReglasDesdeRegistro
    // en lib/reglas.ts, que es quien lo escribe).
    const filasCrudas = await leerFilas(supabase, d.id, {
      ...(cFecha && { f: cFecha.key }),
      ...(cMonto && { m: cMonto.key }),
      ...(cCosto && { co: cCosto.key }),
      ...(cProducto && { p: cProducto.key }),
      ...(cCantidad && { cant: cCantidad.key }),
      ...(cCliente && { c: cCliente.key }),
      ...(cProveedor && { pr: cProveedor.key }),
      ...(cGastos && { g: cGastos.key }),
      ...(cCategoria && { cat: cCategoria.key }),
      excl: "_excluido_reportes", // clave reservada, ver empiezaConPrefijoReservado en enlaces.ts
    });
    const filas = filasCrudas.filter((f) => f.excl !== "true");

    const plantillas = [
      conFlujoCaja && "flujo_caja",
      conTotales && "ventas_mensuales",
      conTopProducto && "top_productos",
      conTopCliente && "top_clientes",
      conTopProveedor && "top_proveedores",
      conSumaTotal && "total_simple",
      conGastos && "gastos_adicionales",
      conCategoria && "por_categoria",
      conMargenProducto && "margen_productos",
    ].filter((x): x is string => !!x);

    let metas: ModuloReporte["metas"] = null;
    if (conTopProducto) {
      const { data: metasDataset } = await supabase.from("metas").select("id, producto, cantidad_objetivo").eq("dataset_id", d.id);
      const idPorProducto = new Map((metasDataset ?? []).map((m) => [m.producto, m.id]));
      metas = progresoMetas(
        filas.map((f) => ({ clave: f.p })),
        (metasDataset ?? []).map((m) => ({ producto: m.producto, cantidadObjetivo: m.cantidad_objetivo }))
      ).map((p) => ({ ...p, id: idPorProducto.get(p.producto)! }));
    }

    modulos.push({
      datasetId: d.id,
      nombre: d.nombre,
      tipo: tipoModulo(columnas.map((c) => c.rol), d.nombre),
      plantillas,
      totalesPorMes: conTotales ? totalesPorMes(filas, ahora, 6) : null,
      variacionMensual: conTotales ? variacionMensual(totalesPorMes(filas, ahora, 6)) : null,
      topProducto: conTopProducto ? topPor(filas.map((f) => ({ clave: f.p, m: f.m })), 5) : null,
      promedioDiarioProducto: conPromedioDiario
        ? promedioDiarioPorProducto(filas.map((f) => ({ clave: f.p, cantidad: f.cant })), fechasDistintas(filas), 10)
        : null,
      topCliente: conTopCliente ? topPor(filas.map((f) => ({ clave: f.c, m: f.m })), 5) : null,
      topProveedor: conTopProveedor ? topPor(filas.map((f) => ({ clave: f.pr, m: f.m })), 5) : null,
      // n=20: a diferencia de un "top 5", acá se quiere la composición completa (pocas
      // categorías típicamente), no solo las más grandes.
      porCategoria: conCategoria ? topPor(filas.map((f) => ({ clave: f.cat, m: f.m })), 20) : null,
      topMargenProducto: conMargenProducto ? topPorMargen(filas.map((f) => ({ clave: f.p, m: f.m, costo: f.co })), 10) : null,
      sumaTotal: conSumaTotal ? sumaMonto(filas) : null,
      sumaGastos: conGastos ? sumaMonto(filas.map((f) => ({ m: f.g }))) : null,
      flujoCaja: conFlujoCaja ? flujoCaja(filas.map((f) => ({ m: f.m, costo: f.co })), !!d.incluye_igv) : null,
      metas,
    });
  }

  return modulos;
}

export interface Movimiento {
  id: string;
  datasetId: string;
  datasetNombre: string;
  tipo: "venta" | "compra";
  producto: string | null;
  monto: number | null;
  moneda: string;
  fecha: string;
  sustento: string | null;
}

const TOPE_POR_MODULO = 50;

// Para el Balance: los últimos movimientos de TODOS los módulos de Ventas y
// Compras juntos (no solo uno), ordenados por fecha real si la tabla la tiene,
// o por cuándo se registró si no. Trae hasta 50 recientes de cada módulo (cota
// para no leer un módulo entero) y de ahí se queda con los 50 más nuevos en total.
export async function ultimosMovimientos(supabase: SupabaseClient, empresaId: string, limite = 50): Promise<Movimiento[]> {
  const { data: datasets, error } = await supabase.from("datasets").select("id, nombre, columnas, moneda, plantilla").eq("empresa_id", empresaId);
  if (error) throw new Error(error.message);
  const planActivo = await tieneSuscripcionActiva(supabase, empresaId);

  const candidatos: Movimiento[] = [];
  for (const d of datasets ?? []) {
    if (d.plantilla !== null && !planActivo) continue; // módulo adicional bloqueado
    const columnas = d.columnas as Columna[];
    const tipo = tipoModulo(columnas.map((c) => c.rol), d.nombre);
    if (tipo !== "ventas" && tipo !== "compras") continue;
    const cMonto = columnaConRol(columnas, "monto");
    if (!cMonto) continue;
    const cProducto = columnas.find((c) => esRolProducto(c.rol) && claveValida(c.key));
    const cFecha = columnas.find((c) => c.rol === "fecha" && c.tipo === "fecha" && claveValida(c.key));

    const { data: records, error: errorRecords } = await supabase
      .from("records")
      .select("id, data, sustento, created_at")
      .eq("dataset_id", d.id)
      .order("created_at", { ascending: false })
      .limit(TOPE_POR_MODULO);
    if (errorRecords) throw new Error(errorRecords.message);

    for (const r of records ?? []) {
      const fila = r.data as Record<string, unknown>;
      const monto = Number(fila[cMonto.key]);
      const producto = cProducto ? fila[cProducto.key]?.toString().trim() || null : null;
      const fechaFila = cFecha ? fila[cFecha.key]?.toString() : null;
      candidatos.push({
        id: r.id,
        datasetId: d.id,
        datasetNombre: d.nombre,
        tipo: tipo === "ventas" ? "venta" : "compra",
        producto,
        monto: Number.isFinite(monto) ? monto : null,
        moneda: d.moneda ?? "PEN",
        fecha: fechaFila || r.created_at,
        sustento: r.sustento ?? null,
      });
    }
  }

  return candidatos.sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, limite);
}

export interface ModuloStock { datasetId: string; nombre: string; productos: string[] }

// Qué módulos "parecen" Stock (ver esStock) y qué productos distintos tienen
// cargados -- para que Balance pueda ofrecer el selector de Kardex sin que el
// usuario tenga que entrar al módulo de Stock puntual.
export async function modulosStock(supabase: SupabaseClient, empresaId: string): Promise<ModuloStock[]> {
  const { data: datasets, error } = await supabase.from("datasets").select("id, nombre, columnas, plantilla").eq("empresa_id", empresaId);
  if (error) throw new Error(error.message);
  const planActivo = await tieneSuscripcionActiva(supabase, empresaId);

  const modulos: ModuloStock[] = [];
  for (const d of datasets ?? []) {
    if (d.plantilla !== null && !planActivo) continue; // módulo adicional bloqueado
    const columnas = d.columnas as Columna[];
    if (!esStock(columnas)) continue;
    const cProducto = columnaConRol(columnas, "producto");
    if (!cProducto) continue;

    const { data: records, error: errorRecords } = await supabase
      .from("records")
      .select(`producto:data->>${cProducto.key}`)
      .eq("dataset_id", d.id);
    if (errorRecords) throw new Error(errorRecords.message);

    const productos = [...new Set((records ?? []).map((r) => (r as unknown as { producto: string | null }).producto?.trim()).filter((p): p is string => !!p))]
      .sort((a, b) => a.localeCompare(b, "es"));
    modulos.push({ datasetId: d.id, nombre: d.nombre, productos });
  }
  return modulos;
}

export interface StockPorAlmacen { datasetId: string; datasetNombre: string; cantidad: number }
export interface ProductoCombinado { producto: string; total: number; porAlmacen: StockPorAlmacen[] }

// Vista "multi-almacén": cada módulo de Stock YA es, en los hechos, un almacén
// propio (una tienda, una bodega...) -- esto solo suma por nombre de producto
// entre todos para saber el total real disponible, sin cambiar en nada el
// modelo de datos. Solo tiene sentido mostrarla cuando hay 2+ módulos de Stock.
export async function stockCombinado(supabase: SupabaseClient, empresaId: string): Promise<ProductoCombinado[]> {
  const { data: datasets, error } = await supabase.from("datasets").select("id, nombre, columnas, plantilla").eq("empresa_id", empresaId);
  if (error) throw new Error(error.message);
  const planActivo = await tieneSuscripcionActiva(supabase, empresaId);

  const combinados = new Map<string, ProductoCombinado>();
  for (const d of datasets ?? []) {
    if (d.plantilla !== null && !planActivo) continue; // módulo adicional bloqueado
    const columnas = d.columnas as Columna[];
    if (!esStock(columnas)) continue;
    const cProducto = columnaConRol(columnas, "producto");
    if (!cProducto) continue;

    const { data: records, error: errorRecords } = await supabase
      .from("records")
      .select(`producto:data->>${cProducto.key}, cantidad:data->>cantidad`)
      .eq("dataset_id", d.id);
    if (errorRecords) throw new Error(errorRecords.message);

    for (const r of (records ?? []) as unknown as { producto: string | null; cantidad: string | null }[]) {
      const producto = r.producto?.trim();
      const cantidad = Number(r.cantidad);
      if (!producto || !Number.isFinite(cantidad)) continue;
      const clave = producto.toLowerCase();
      const actual = combinados.get(clave) ?? { producto, total: 0, porAlmacen: [] };
      actual.total += cantidad;
      actual.porAlmacen.push({ datasetId: d.id, datasetNombre: d.nombre, cantidad });
      combinados.set(clave, actual);
    }
  }
  return [...combinados.values()].sort((a, b) => a.producto.localeCompare(b.producto, "es"));
}

// Texto plano con solo los números ya calculados (nunca filas/registros crudos) para
// mandarle a la IA. Determinista y acotado: nada de volcar la base, solo lo que ya
// se le muestra al usuario en Reportes.
// `omitirNombresCliente`: "Top clientes" por definición expone nombres (es un ranking
// por cliente) -- para el camino que va a un tercero (Gemini) se arma sin esa línea,
// aunque internamente/en pantalla (donde el dueño ve sus propios datos) sí se muestra.
export function resumenParaIA(modulos: ModuloReporte[], opciones?: { omitirNombresCliente?: boolean }): string {
  if (modulos.length === 0) return "Todavía no hay módulos con suficientes datos para reportar.";
  return modulos
    .map((m) => {
      const lineas = [`Módulo "${m.nombre}":`];
      if (m.flujoCaja) {
        const f = m.flujoCaja;
        lineas.push(`  Ventas: S/ ${f.ventas}, Costos: S/ ${f.costos}, Ganancia neta: S/ ${f.gananciaNeta}`);
      }
      if (m.totalesPorMes) {
        const ultimos = m.totalesPorMes.map((t) => `${t.mes}: S/ ${t.total}`).join(", ");
        lineas.push(`  Ventas por mes (últimos ${m.totalesPorMes.length}): ${ultimos}`);
      }
      if (m.sumaTotal !== null) lineas.push(`  Total: S/ ${m.sumaTotal}`);
      if (m.sumaGastos !== null) lineas.push(`  Gastos adicionales: S/ ${m.sumaGastos}`);
      if (m.topProducto?.length) lineas.push(`  Top productos: ${m.topProducto.map((p) => `${p.clave} (${p.total > 0 ? "S/ " + p.total : p.veces + "x"})`).join(", ")}`);
      if (m.topMargenProducto?.length) lineas.push(`  Top productos por margen: ${m.topMargenProducto.slice(0, 5).map((p) => `${p.clave} (margen S/ ${p.margen})`).join(", ")}`);
      if (m.topCliente?.length && !opciones?.omitirNombresCliente) {
        lineas.push(`  Top clientes: ${m.topCliente.map((c) => `${c.clave} (${c.total > 0 ? "S/ " + c.total : c.veces + "x"})`).join(", ")}`);
      }
      if (m.topProveedor?.length && !opciones?.omitirNombresCliente) {
        lineas.push(`  Top proveedores: ${m.topProveedor.map((c) => `${c.clave} (${c.total > 0 ? "S/ " + c.total : c.veces + "x"})`).join(", ")}`);
      }
      if (m.metas?.length) lineas.push(`  Metas: ${m.metas.map((x) => `${x.producto} ${x.vendidos}/${x.objetivo}${x.alcanzada ? " lograda" : ""}`).join(", ")}`);
      return lineas.join("\n");
    })
    .join("\n\n");
}

// Columnas sin rol (no son monto/costo/producto/cliente/fecha/teléfono) -- lo que
// el usuario tipeó pero la plataforma no sabe qué significa (edad, zona de entrega,
// talla...). Se resumen por frecuencia (top 5 valores + % de las filas) en vez de
// mandar las filas crudas: mismo patrón útil para la IA, una fracción del texto,
// y cero riesgo de que se cuele un dato sensible fila por fila -- ya nunca se le
// manda un registro completo a Gemini, solo números ya calculados.
const TOPE_VALORES_POR_COLUMNA_LIBRE = 5;

interface ColumnaLibreResumen {
  label: string;
  principales: { valor: string; cantidad: number; porcentaje: number }[];
}

async function agregarColumnasLibres(
  supabase: SupabaseClient,
  datasetId: string,
  columnas: Columna[]
): Promise<ColumnaLibreResumen[]> {
  const libres = columnas.filter((c) => !c.rol && c.tipo === "texto" && claveValida(c.key)).slice(0, 5);
  if (libres.length === 0) return [];

  const claves = Object.fromEntries(libres.map((c) => [c.key, c.key]));
  const filas = await leerFilas(supabase, datasetId, claves);

  return libres
    .map((c) => {
      const conteo = new Map<string, number>();
      let total = 0;
      for (const fila of filas) {
        const v = fila[c.key]?.toString().trim();
        if (!v) continue;
        conteo.set(v, (conteo.get(v) ?? 0) + 1);
        total++;
      }
      const principales = [...conteo.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, TOPE_VALORES_POR_COLUMNA_LIBRE)
        .map(([valor, cantidad]) => ({ valor, cantidad, porcentaje: Math.round((cantidad / total) * 100) }));
      return { label: c.label, principales };
    })
    .filter((c) => c.principales.length > 0);
}

// Igual que resumenParaIA, pero agrega además el resumen de columnas libres de
// cada módulo (ver arriba). Todo lo que viaja a Gemini es un número o un % ya
// calculado por la plataforma -- nunca una fila ni un nombre de cliente/teléfono.
export async function resumenConLibresParaIA(supabase: SupabaseClient, empresaId: string, modulos: ModuloReporte[]): Promise<string> {
  const agregados = resumenParaIA(modulos, { omitirNombresCliente: true });
  if (modulos.length === 0) return agregados;

  const { data: datasets } = await supabase
    .from("datasets")
    .select("id, columnas")
    .eq("empresa_id", empresaId)
    .in("id", modulos.map((m) => m.datasetId));
  const columnasPorId = new Map((datasets ?? []).map((d) => [d.id, d.columnas as Columna[]]));

  const bloques: string[] = [];
  for (const m of modulos) {
    const columnas = columnasPorId.get(m.datasetId) ?? [];
    const libres = await agregarColumnasLibres(supabase, m.datasetId, columnas);
    if (libres.length === 0) continue;
    const lineas = libres.map((c) => `  ${c.label}: ${c.principales.map((p) => `${p.valor} (${p.porcentaje}%)`).join(", ")}`);
    bloques.push(`Otros datos de "${m.nombre}":\n${lineas.join("\n")}`);
  }

  return bloques.length ? `${agregados}\n\n${bloques.join("\n\n")}` : agregados;
}

// Huella de los números que le importan a un highlight (sin ids ni nombres de
// módulo, que no cambian el contenido). La decide la plataforma, no la IA: si la
// huella de hoy es igual a la del último highlight guardado, no cambió nada que
// valga la pena contarle de nuevo al usuario, así que no se gasta una llamada.
export function huellaModulos(modulos: ModuloReporte[]): string {
  const datos = modulos.map((m) => ({
    totalesPorMes: m.totalesPorMes,
    topProducto: m.topProducto,
    topCliente: m.topCliente,
    topProveedor: m.topProveedor,
    sumaTotal: m.sumaTotal,
    sumaGastos: m.sumaGastos,
    flujoCaja: m.flujoCaja,
    topMargenProducto: m.topMargenProducto,
    metas: m.metas?.map(({ id, ...resto }) => resto), // el id de la meta es aleatorio, no un dato real
  }));
  return createHash("sha256").update(JSON.stringify(datos)).digest("hex");
}
