import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { crearClienteServidor } from "@/lib/supabase/server";
import { agruparHojas, validarArchivoExcel, type Columna, type GrupoHojas } from "@/lib/excel-parser";
import { insertarRegistros, deshacerTabla, MAX_FILAS_IMPORTACION } from "@/lib/insertar";
import { limiteModulos } from "@/lib/limites";
import { tipoModulo, validarCamposRegistro, esRolProducto } from "@/lib/roles";
import { reclasificarEstadosPorVencimiento } from "@/lib/estadoVencimiento";
import { rolRestringido } from "@/lib/permisos";
import {
  dividirVentasYCompras,
  preciosDeCompra,
  combinarPrecios,
  completarCostos,
  cantidadesDeStock,
  separarVentaYCosto,
  valoresDistintos,
  type PrecioCompra,
} from "@/lib/divisor";
import { clasificarVentaCompraConIA } from "@/lib/sugerencia-ia";
import type { Regla } from "@/lib/reglas";
import { plantillaPorClave } from "@/lib/recetas";

// El asistente de importación ya mostró los grupos (vía /api/upload/grupos) y el
// usuario eligió cuáles quedarse, con nombre y roles ya confirmados/editados. Aquí se
// vuelve a leer el mismo archivo (no se guardó nada entre pasos) y se crea solo eso.
interface SeleccionGrupo {
  incluir: boolean;
  nombre?: string;
  columnas?: { key: string; label: string; rol: string | null }[];
  // Si esta tabla tiene columna de Producto, el usuario pudo pedir que además se
  // cree un catálogo a partir de sus productos: "stock" (Producto + Cantidad,
  // retail real) o "servicios" (Producto + Precio, sin cantidad contada --
  // membresías, matrículas, cualquier servicio sin insumos).
  catalogo?: "stock" | "servicios";
  // Si esta tabla tiene columna de Tipo de movimiento, el usuario pudo pedir que
  // se divida en Ventas y Compras en vez de un solo módulo mixto.
  dividir?: boolean;
  // Si esta tabla tiene Monto y Costo en la MISMA fila (sin Tipo), el usuario
  // pudo pedir separarla en Ventas y Compras (ver separarVentaYCosto).
  separar?: boolean;
  // Nombre elegido a mano para cada mitad cuando dividir/separar está marcado
  // -- si no vienen (o vienen vacíos), se usa "<nombre> - Ventas"/"- Compras".
  nombreVentas?: string;
  nombreCompras?: string;
  // Si el usuario eligió "cargar en un módulo existente" en vez de crear uno
  // nuevo: el id de ese dataset ya existente, o "nuevo"/ausente para crear.
  // destinoNormal aplica cuando NI dividir NI separar están marcados (un solo
  // módulo); destinoVentas/destinoCompras cuando sí (cada mitad por separado);
  // destinoStock/destinoServicios para el catálogo opcional (ver "catalogo").
  destinoNormal?: string;
  destinoVentas?: string;
  destinoCompras?: string;
  destinoStock?: string;
  destinoServicios?: string;
}

// Evita 2 módulos con el mismo nombre en la misma empresa (ej. el usuario ya
// tiene "Ventas" -- creado por Frondix o por una importación anterior -- y
// elige explícitamente "Crear un módulo nuevo" para una hoja que también se
// llama "Ventas"): agrega "(2)", "(3)"... hasta encontrar uno libre. Se
// consulta de nuevo en cada llamada (no se cachea la lista), así que módulos
// creados antes en esta MISMA importación (ej. "Ventas" y después "Stock")
// también se ven y no chocan entre sí.
async function nombreDisponible(supabase: SupabaseClient, empresaId: string, nombreDeseado: string): Promise<string> {
  const { data } = await supabase.from("datasets").select("nombre").eq("empresa_id", empresaId);
  const existentes = new Set((data ?? []).map((d) => d.nombre.trim().toLowerCase()));
  const base = nombreDeseado.trim();
  if (!existentes.has(base.toLowerCase())) return base;
  let n = 2;
  while (existentes.has(`${base} (${n})`.toLowerCase())) n++;
  return `${base} (${n})`;
}

// Crea una tabla maestra (Clientes/Proveedores) con un valor por fila, para
// enlazar la columna de Cliente/Proveedor de Ventas/Compras a algo real en
// vez de texto suelto -- así el registro manual puede elegir de una lista
// (o crear uno nuevo, ver /api/records/[datasetId]). Si falla, no revienta
// la importación: el módulo principal ya quedó bien creado sin esto.
async function crearTablaMaestra(
  supabase: SupabaseClient,
  empresaId: string,
  nombreDeseado: string,
  valores: string[]
): Promise<{ datasetId: string; columnaKey: string } | null> {
  if (valores.length === 0) return null;
  const nombre = await nombreDisponible(supabase, empresaId, nombreDeseado);
  const columnas: Columna[] = [{ key: "nombre", label: "Nombre", tipo: "texto", rol: null, sospechosa: false }];
  const { data: dataset, error } = await supabase.from("datasets").insert({ empresa_id: empresaId, nombre, columnas }).select().single();
  if (error || !dataset) return null;
  const errorInsertar = await insertarRegistros(supabase, dataset.id, valores.map((nombre) => ({ nombre })));
  if (errorInsertar) {
    await deshacerTabla(supabase, dataset.id);
    return null;
  }
  return { datasetId: dataset.id, columnaKey: "nombre" };
}

// Arma la tabla maestra de Clientes o Proveedores a partir de los valores
// distintos de la columna de contraparte, y enlaza esa columna a la maestra --
// mismo resultado para los 3 caminos de importación (normal, dividir por
// Tipo, separar por Monto+Costo). `destino` trae las columnas REALES del
// módulo donde van a parar los datos (que en el camino "acoplar a uno
// existente" puede tener otra key que la del Excel) -- si esa columna YA
// estaba enlazada a algo (un módulo existente que ya tenía su propia tabla de
// Clientes/Proveedores), no se crea una maestra nueva ni se toca el enlace.
async function crearMaestroSiNoEnlazado(
  supabase: SupabaseClient,
  empresaId: string,
  destino: { datasetId: string; columnas: Columna[] } | undefined,
  filasOrigen: Record<string, unknown>[],
  claveOrigen: string,
  rol: "cliente" | "proveedor",
  nombreTabla: string
): Promise<{ datasetId: string; nombre: string; filasImportadas: number } | null> {
  if (!destino) return null;
  const col = destino.columnas.find((c) => c.rol === rol);
  if (!col || col.enlace) return null;
  const valores = valoresDistintos(filasOrigen, claveOrigen);
  const maestro = await crearTablaMaestra(supabase, empresaId, nombreTabla, valores);
  if (!maestro) return null;
  const { data: ds } = await supabase.from("datasets").select("columnas").eq("id", destino.datasetId).single();
  if (ds) {
    const cols = (ds.columnas as Columna[]).map((c) => (c.key === col.key ? { ...c, enlace: maestro } : c));
    await supabase.from("datasets").update({ columnas: cols }).eq("id", destino.datasetId);
  }
  return { datasetId: maestro.datasetId, nombre: nombreTabla, filasImportadas: valores.length };
}

// Mismo "dato maestro" que Clientes/Proveedores, para la columna Categoría
// (rol "categoria", ver roles.ts) -- a diferencia de Cliente/Proveedor, una
// categoría no distingue Ventas de Compras, así que UNA sola tabla
// "Categorías" se enlaza a la vez en Ventas Y Compras cuando el camino
// "dividir por Tipo" generó los dos módulos con esa misma columna. Mismo
// chequeo de "ya enlazado" que crearMaestroSiNoEnlazado, por destino.
async function crearMaestroCategoriaSiNoEnlazado(
  supabase: SupabaseClient,
  empresaId: string,
  objetivos: { destino: { datasetId: string; columnas: Columna[] } | undefined; filas: Record<string, unknown>[]; claveOrigen: string }[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number } | null> {
  const targets = objetivos
    .map((o) => {
      if (!o.destino) return null;
      const col = o.destino.columnas.find((c) => c.rol === "categoria");
      if (!col || col.enlace) return null;
      return { datasetId: o.destino.datasetId, colKey: col.key, filas: o.filas, claveOrigen: o.claveOrigen };
    })
    .filter((x): x is { datasetId: string; colKey: string; filas: Record<string, unknown>[]; claveOrigen: string } => !!x);
  if (targets.length === 0) return null;
  const valores = [...new Set(targets.flatMap((t) => valoresDistintos(t.filas, t.claveOrigen)))].sort((a, b) => a.localeCompare(b, "es"));
  const maestro = await crearTablaMaestra(supabase, empresaId, "Categorías", valores);
  if (!maestro) return null;
  for (const t of targets) {
    const { data: ds } = await supabase.from("datasets").select("columnas").eq("id", t.datasetId).single();
    if (ds) {
      const cols = (ds.columnas as Columna[]).map((c) => (c.key === t.colKey ? { ...c, enlace: maestro } : c));
      await supabase.from("datasets").update({ columnas: cols }).eq("id", t.datasetId);
    }
  }
  return { datasetId: maestro.datasetId, nombre: "Categorías", filasImportadas: valores.length };
}

// Crea el módulo Stock opcional (Producto + Cantidad, una fila por producto
// distinto) y lo enlaza SIMÉTRICAMENTE con cada módulo que lo pidió: Stock ->
// primer módulo (para que el formulario de Stock autocomplete con productos ya
// conocidos) y cada módulo -> Stock (para que el registro manual sepa qué
// Stock ajustar solo, ver lib/stock.ts). Reusado por el camino normal, el
// dividido por Tipo y el separado por Monto+Costo -- en los dos últimos, un
// mismo producto puede repetirse en Ventas y Compras, por eso ambos quedan
// enlazados al mismo Stock en vez de crear uno por mitad.
async function crearModuloStockSiPedido(
  supabase: SupabaseClient,
  empresaId: string,
  productos: string[],
  stockGlobal: Map<string, number>,
  datasetsAEnlazar: { datasetId: string; columnaKey: string }[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number } | null> {
  if (productos.length === 0 || datasetsAEnlazar.length === 0) return null;

  const primero = datasetsAEnlazar[0];
  const columnasStock: Columna[] = [
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false, enlace: { datasetId: primero.datasetId, columnaKey: primero.columnaKey } },
    { key: "cantidad", label: "Cantidad", tipo: "numero", rol: null, sospechosa: false },
  ];
  const nombreStock = await nombreDisponible(supabase, empresaId, "Stock");
  const { data: datasetStock, error } = await supabase
    .from("datasets")
    .insert({ empresa_id: empresaId, nombre: nombreStock, columnas: columnasStock })
    .select()
    .single();
  if (error || !datasetStock) return null;

  const filas = productos.map((producto) => ({ producto, cantidad: stockGlobal.get(producto) ?? 0 }));
  const errorInsertar = await insertarRegistros(supabase, datasetStock.id, filas);
  if (errorInsertar) {
    await deshacerTabla(supabase, datasetStock.id);
    return null;
  }

  for (const d of datasetsAEnlazar) {
    const { data: ds } = await supabase.from("datasets").select("columnas, reglas").eq("id", d.datasetId).single();
    if (ds) {
      const cols = (ds.columnas as Columna[]).map((c) =>
        c.key === d.columnaKey ? { ...c, enlace: { datasetId: datasetStock.id, columnaKey: "producto" } } : c
      );
      // Mismo criterio que enlazarStockAutomatico (datasets/crear/route.ts):
      // la regla es un espejo 1:1 del enlace recién creado, para que el ajuste
      // de Stock se vea y se pueda apagar desde "Editar tabla y campos".
      const reglasActuales = (ds.reglas as Regla[]) ?? [];
      const construida = plantillaPorClave("ajustar_stock").construir(cols, "");
      const nuevasReglas = reglasActuales.some((r) => r.accion.tipo === "ajustar_stock") || !construida
        ? reglasActuales
        : [...reglasActuales, { ...construida, id: crypto.randomUUID() } satisfies Regla];
      await supabase.from("datasets").update({ columnas: cols, reglas: nuevasReglas }).eq("id", d.datasetId);
    }
  }

  return { datasetId: datasetStock.id, nombre: datasetStock.nombre, filasImportadas: filas.length };
}

// Variante de crearModuloStockSiPedido para cuando el usuario eligió acoplar
// a un módulo Stock YA EXISTENTE en vez de crear uno nuevo: agrega solo los
// productos que todavía no están ahí (comparados contra los registros reales
// del dataset, no contra lo que se acaba de importar) y enlaza cada módulo
// de Ventas/Compras que lo pidió -- salvo que esa columna de Producto ya
// estuviera enlazada a algo (a este Stock u otro), en cuyo caso no se toca.
async function acoplarStock(
  supabase: SupabaseClient,
  stockDatasetId: string,
  productos: string[],
  stockGlobal: Map<string, number>,
  datasetsAEnlazar: { datasetId: string; columnaKey: string }[],
  avisos: string[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number } | null> {
  const { data: stockDs } = await supabase.from("datasets").select("nombre, columnas").eq("id", stockDatasetId).single();
  if (!stockDs) return null;
  const columnasStock = stockDs.columnas as Columna[];
  const colProducto = columnasStock.find((c) => esRolProducto(c.rol));
  if (!colProducto) {
    avisos.push(`"${stockDs.nombre}" no tiene una columna de Producto reconocible -- no se le pudieron agregar productos.`);
    return null;
  }
  const colCantidad = columnasStock.find((c) => c.key === "cantidad") ?? columnasStock.find((c) => c.rol === "stock");

  const { data: existentes } = await supabase.from("records").select("data").eq("dataset_id", stockDatasetId).is("eliminado_en", null);
  const yaExisten = new Set((existentes ?? []).map((r) => String((r.data as Record<string, unknown>)[colProducto.key] ?? "")));
  const nuevos = productos.filter((p) => !yaExisten.has(p));
  if (nuevos.length > 0) {
    const filas = nuevos.map((producto) => ({
      [colProducto.key]: producto,
      ...(colCantidad ? { [colCantidad.key]: stockGlobal.get(producto) ?? 0 } : {}),
    }));
    const errorInsertar = await insertarRegistros(supabase, stockDatasetId, filas);
    if (errorInsertar) avisos.push(`No se pudieron agregar los productos nuevos a "${stockDs.nombre}": ${errorInsertar}`);
  }

  for (const d of datasetsAEnlazar) {
    const { data: ds } = await supabase.from("datasets").select("columnas, reglas").eq("id", d.datasetId).single();
    if (!ds) continue;
    const colYa = (ds.columnas as Columna[]).find((c) => c.key === d.columnaKey);
    if (colYa?.enlace) continue; // ya enlazado a algo, no se toca
    const cols = (ds.columnas as Columna[]).map((c) =>
      c.key === d.columnaKey ? { ...c, enlace: { datasetId: stockDatasetId, columnaKey: colProducto.key } } : c
    );
    const reglasActuales = (ds.reglas as Regla[]) ?? [];
    const construida = plantillaPorClave("ajustar_stock").construir(cols, "");
    const nuevasReglas = reglasActuales.some((r) => r.accion.tipo === "ajustar_stock") || !construida
      ? reglasActuales
      : [...reglasActuales, { ...construida, id: crypto.randomUUID() } satisfies Regla];
    await supabase.from("datasets").update({ columnas: cols, reglas: nuevasReglas }).eq("id", d.datasetId);
  }

  return { datasetId: stockDatasetId, nombre: stockDs.nombre, filasImportadas: nuevos.length };
}

// Variante de crearModuloStockSiPedido para un catálogo de Servicios (Producto
// + Precio, ver esServicios en lib/stock.ts): mismo mecanismo, pero SIN
// "cantidad" (un servicio no se cuenta como inventario) y CON un precio real
// por producto (precioGlobal, derivado del Monto/Costo de la hoja de origen --
// ver donde se arma en el loop principal). Tampoco se enlaza la regla
// "Ajustar Stock automáticamente": sin cantidad ni composición, esa regla
// sería un no-op invisible (mismo criterio que enlazarStockAutomatico en
// datasets/crear/route.ts).
async function crearModuloServiciosSiPedido(
  supabase: SupabaseClient,
  empresaId: string,
  productos: string[],
  precioGlobal: Map<string, number>,
  datasetsAEnlazar: { datasetId: string; columnaKey: string }[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number } | null> {
  if (productos.length === 0 || datasetsAEnlazar.length === 0) return null;

  const primero = datasetsAEnlazar[0];
  const columnasServicios: Columna[] = [
    { key: "producto", label: "Servicio", tipo: "texto", rol: "producto", sospechosa: false, enlace: { datasetId: primero.datasetId, columnaKey: primero.columnaKey } },
    { key: "precio", label: "Precio", tipo: "numero", rol: "precio", sospechosa: false },
  ];
  const nombreServicios = await nombreDisponible(supabase, empresaId, "Servicios");
  const { data: datasetServicios, error } = await supabase
    .from("datasets")
    .insert({ empresa_id: empresaId, nombre: nombreServicios, columnas: columnasServicios })
    .select()
    .single();
  if (error || !datasetServicios) return null;

  const filas = productos.map((producto) => ({ producto, precio: precioGlobal.get(producto) ?? 0 }));
  const errorInsertar = await insertarRegistros(supabase, datasetServicios.id, filas);
  if (errorInsertar) {
    await deshacerTabla(supabase, datasetServicios.id);
    return null;
  }

  for (const d of datasetsAEnlazar) {
    const { data: ds } = await supabase.from("datasets").select("columnas").eq("id", d.datasetId).single();
    if (ds) {
      const cols = (ds.columnas as Columna[]).map((c) =>
        c.key === d.columnaKey ? { ...c, enlace: { datasetId: datasetServicios.id, columnaKey: "producto" } } : c
      );
      await supabase.from("datasets").update({ columnas: cols }).eq("id", d.datasetId);
    }
  }

  return { datasetId: datasetServicios.id, nombre: datasetServicios.nombre, filasImportadas: filas.length };
}

// Variante de acoplarStock para acoplar a un catálogo de Servicios YA
// EXISTENTE -- mismo mecanismo (solo agrega los productos que todavía no
// están), pero completando "precio" en vez de "cantidad".
async function acoplarServicios(
  supabase: SupabaseClient,
  serviciosDatasetId: string,
  productos: string[],
  precioGlobal: Map<string, number>,
  datasetsAEnlazar: { datasetId: string; columnaKey: string }[],
  avisos: string[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number } | null> {
  const { data: serviciosDs } = await supabase.from("datasets").select("nombre, columnas").eq("id", serviciosDatasetId).single();
  if (!serviciosDs) return null;
  const columnasServicios = serviciosDs.columnas as Columna[];
  const colProducto = columnasServicios.find((c) => esRolProducto(c.rol));
  if (!colProducto) {
    avisos.push(`"${serviciosDs.nombre}" no tiene una columna de Producto reconocible -- no se le pudieron agregar servicios.`);
    return null;
  }
  const colPrecio = columnasServicios.find((c) => c.rol === "precio" || c.rol === "monto");

  const { data: existentes } = await supabase.from("records").select("data").eq("dataset_id", serviciosDatasetId).is("eliminado_en", null);
  const yaExisten = new Set((existentes ?? []).map((r) => String((r.data as Record<string, unknown>)[colProducto.key] ?? "")));
  const nuevos = productos.filter((p) => !yaExisten.has(p));
  if (nuevos.length > 0) {
    const filas = nuevos.map((producto) => ({
      [colProducto.key]: producto,
      ...(colPrecio ? { [colPrecio.key]: precioGlobal.get(producto) ?? 0 } : {}),
    }));
    const errorInsertar = await insertarRegistros(supabase, serviciosDatasetId, filas);
    if (errorInsertar) avisos.push(`No se pudieron agregar los servicios nuevos a "${serviciosDs.nombre}": ${errorInsertar}`);
  }

  for (const d of datasetsAEnlazar) {
    const { data: ds } = await supabase.from("datasets").select("columnas").eq("id", d.datasetId).single();
    if (!ds) continue;
    const colYa = (ds.columnas as Columna[]).find((c) => c.key === d.columnaKey);
    if (colYa?.enlace) continue; // ya enlazado a algo, no se toca
    const cols = (ds.columnas as Columna[]).map((c) =>
      c.key === d.columnaKey ? { ...c, enlace: { datasetId: serviciosDatasetId, columnaKey: colProducto.key } } : c
    );
    await supabase.from("datasets").update({ columnas: cols }).eq("id", d.datasetId);
  }

  return { datasetId: serviciosDatasetId, nombre: serviciosDs.nombre, filasImportadas: nuevos.length };
}

// Crea un módulo: completa la fecha si falta (ver abajo), inserta el dataset
// y sus filas. Reusado para el camino normal, cada mitad de un grupo
// dividido, y el módulo Stock.
async function crearModulo(
  supabase: SupabaseClient,
  empresaId: string,
  nombreDeseado: string,
  columnasBase: Columna[],
  filasBase: Record<string, unknown>[],
  avisos: string[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number; columnas: Columna[] } | { error: string }> {
  // Los reportes/highlights dependen de tener una fecha (tendencia mensual,
  // "últimos 50 registros"). Si no hay ninguna columna de fecha, se agrega una
  // con la fecha de hoy como referencia en vez de dejarlo sin fecha.
  let columnas = columnasBase;
  let filas = filasBase;
  if (!columnas.some((c) => c.rol === "fecha")) {
    const hoy = new Date().toISOString().slice(0, 10);
    columnas = [...columnas, { key: "fecha_carga", label: "Fecha de carga", tipo: "fecha", rol: "fecha", sospechosa: false }];
    filas = filasBase.map((f) => ({ ...f, fecha_carga: hoy }));
  }

  const nombre = await nombreDisponible(supabase, empresaId, nombreDeseado);
  const { data: dataset, error: errorDataset } = await supabase
    .from("datasets")
    .insert({ empresa_id: empresaId, nombre, columnas })
    .select()
    .single();
  if (errorDataset || !dataset) return { error: errorDataset?.message ?? "No se pudo crear uno de los módulos" };

  // Mismas reglas que el alta manual (obligatorios según venta/compra, sin
  // montos negativos) -- acá solo avisan, nunca bloquean la importación: un
  // Excel real de cientos de filas no debería fallar entero por unas pocas
  // mal cargadas, se le avisa al usuario para que las revise ya importadas.
  const invalidas = filas.filter((f) => validarCamposRegistro(columnas, f, nombre) !== null).length;
  if (invalidas > 0) {
    avisos.push(`${invalidas} fila(s) de "${nombre}" tienen un campo obligatorio vacío o un monto negativo -- se importaron igual, revísalas.`);
  }

  const errorInsertar = await insertarRegistros(supabase, dataset.id, filas);
  if (errorInsertar) {
    await deshacerTabla(supabase, dataset.id);
    return { error: `No se pudo importar "${nombre}": ${errorInsertar}` };
  }

  return { datasetId: dataset.id, nombre, filasImportadas: filas.length, columnas };
}

// Variante de crearModulo para cuando el usuario eligió acoplar a un módulo
// YA EXISTENTE en vez de crear uno nuevo: mapea cada columna del Excel a una
// columna del destino por ROL (si tiene uno asignado) o por LABEL (si no
// tiene rol) -- la que no calce con ninguna se agrega como columna nueva al
// destino (así el módulo existente queda "al día" con lo que trae este
// Excel, en vez de descartar esos datos o crear un módulo duplicado).
async function cargarEnModuloExistente(
  supabase: SupabaseClient,
  datasetId: string,
  columnasOrigen: Columna[],
  filasOrigen: Record<string, unknown>[],
  avisos: string[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number; columnas: Columna[] } | { error: string }> {
  const { data: destino, error } = await supabase.from("datasets").select("nombre, columnas").eq("id", datasetId).single();
  if (error || !destino) return { error: "No se encontró el módulo existente elegido para cargar los datos" };
  let columnasDestino = destino.columnas as Columna[];

  // "producto" y "servicio" son el mismo campo de negocio con 2 etiquetas
  // distintas (ver esRolProducto en roles.ts) -- sin este caso especial, subir
  // una columna marcada "Servicio" a un módulo cuyo campo ya existente usa
  // literal "producto" (ej. el "Plan" de la plantilla de Membresías) nunca
  // calzaba por igualdad estricta de rol, y terminaba creando una columna
  // NUEVA vacía de enlace en vez de cargar los datos reales en el campo que
  // ya estaba enlazado al catálogo de Servicios (bug real: el catálogo
  // quedaba en 0 registros porque leía del campo viejo, vacío).
  const rolesCoinciden = (a: Columna["rol"], b: Columna["rol"]) => a === b || (esRolProducto(a) && esRolProducto(b));
  const mapaClaves = new Map<string, string>(); // key en el Excel -> key real en el destino
  for (const co of columnasOrigen) {
    const match =
      (co.rol && columnasDestino.find((cd) => rolesCoinciden(cd.rol, co.rol))) ||
      columnasDestino.find((cd) => cd.label.trim().toLowerCase() === co.label.trim().toLowerCase());
    if (match) {
      mapaClaves.set(co.key, match.key);
    } else {
      let key = co.key;
      let n = 2;
      while (columnasDestino.some((cd) => cd.key === key)) key = `${co.key}_${n++}`;
      columnasDestino = [...columnasDestino, { ...co, key }];
      mapaClaves.set(co.key, key);
      avisos.push(`Se agregó la columna "${co.label}" al módulo "${destino.nombre}" para poder cargar estos datos ahí.`);
    }
  }

  const filas = filasOrigen.map((f) => {
    const nueva: Record<string, unknown> = {};
    for (const [keyOrigen, valor] of Object.entries(f)) {
      const keyDestino = mapaClaves.get(keyOrigen);
      if (keyDestino) nueva[keyDestino] = valor;
    }
    return nueva;
  });

  // Si el destino ya tiene una columna de Fecha y el Excel no traía ninguna
  // (mapeada a ella), se completa con la fecha de hoy -- mismo criterio que
  // crearModulo() usa para un módulo nuevo sin fecha.
  const colFechaDestino = columnasDestino.find((c) => c.rol === "fecha");
  if (colFechaDestino && !columnasOrigen.some((c) => c.rol === "fecha")) {
    const hoy = new Date().toISOString().slice(0, 10);
    for (const f of filas) f[colFechaDestino.key] = hoy;
  }

  if (columnasDestino !== destino.columnas) {
    await supabase.from("datasets").update({ columnas: columnasDestino }).eq("id", datasetId);
  }

  const invalidas = filas.filter((f) => validarCamposRegistro(columnasDestino, f, destino.nombre) !== null).length;
  if (invalidas > 0) {
    avisos.push(`${invalidas} fila(s) para "${destino.nombre}" tienen un campo obligatorio vacío o un monto negativo -- se cargaron igual, revísalas.`);
  }

  const errorInsertar = await insertarRegistros(supabase, datasetId, filas);
  if (errorInsertar) return { error: `No se pudo cargar en "${destino.nombre}": ${errorInsertar}` };

  return { datasetId, nombre: destino.nombre, filasImportadas: filas.length, columnas: columnasDestino };
}

// Punto único de entrada para "crear o acoplar": si `destino` trae el id de un
// módulo ya existente, los datos se cargan ahí (extendiendo su estructura si
// hace falta); si no (ausente o "nuevo"), se crea un módulo nuevo como siempre.
async function crearOAcoplar(
  supabase: SupabaseClient,
  empresaId: string,
  destino: string | undefined,
  nombre: string,
  columnasBase: Columna[],
  filasBase: Record<string, unknown>[],
  avisos: string[]
): Promise<{ datasetId: string; nombre: string; filasImportadas: number; columnas: Columna[] } | { error: string }> {
  const r =
    destino && destino !== "nuevo"
      ? await cargarEnModuloExistente(supabase, destino, columnasBase, filasBase, avisos)
      : await crearModulo(supabase, empresaId, nombre, columnasBase, filasBase, avisos);
  // Si el módulo tiene Fecha de vencimiento + Estado de ciclo de vida (ver
  // estadoVencimiento.ts), deja los registros recién cargados ya clasificados
  // (Activa/Vencida, etc.) sin esperar al cron diario.
  if (!("error" in r)) await reclasificarEstadosPorVencimiento(supabase, r.datasetId, r.columnas);
  return r;
}

// Columnas de un grupo con label/rol ya editados por el usuario -- sin tocar
// key/tipo, que siguen decidiendo lo que ya extrajo el parser.
function columnasEditadas(grupo: GrupoHojas, sel: SeleccionGrupo | undefined): Columna[] {
  return grupo.columnas.map((c) => {
    const edicion = sel?.columnas?.find((e) => e.key === c.key);
    return edicion ? { ...c, label: edicion.label || c.label, rol: (edicion.rol as Columna["rol"]) ?? null } : c;
  });
}

export async function POST(request: NextRequest) {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const form = await request.formData();
  const archivo = form.get("archivo");
  const empresaId = form.get("empresaId");
  const seleccionRaw = form.get("seleccion");

  if (!(archivo instanceof File) || typeof empresaId !== "string") {
    return NextResponse.json({ error: "Faltan datos: archivo o empresaId" }, { status: 400 });
  }
  const errorArchivo = validarArchivoExcel(archivo);
  if (errorArchivo) return NextResponse.json({ error: errorArchivo }, { status: 400 });

  // Subir/crear módulos es tarea de dueño/admin/miembro -- un vendedor no
  // puede crear ni reestructurar módulos, solo registrar ventas.
  const { data: miMembresia } = await supabase.from("miembros").select("rol").eq("empresa_id", empresaId).eq("user_id", user.id).single();
  if (rolRestringido(miMembresia?.rol)) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }

  let grupos, hojasOmitidas;
  try {
    const buffer = await archivo.arrayBuffer();
    ({ grupos, hojasOmitidas } = agruparHojas(buffer, 6));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "No se pudo leer el Excel" },
      { status: 422 }
    );
  }

  if (grupos.length === 0) {
    return NextResponse.json({ error: "No se encontraron hojas con datos para importar" }, { status: 422 });
  }

  // Sin selección explícita, se mantiene el comportamiento anterior: importar todo.
  let seleccion: (SeleccionGrupo | undefined)[] = grupos.map(() => undefined);
  if (typeof seleccionRaw === "string") {
    try {
      seleccion = JSON.parse(seleccionRaw);
    } catch {
      return NextResponse.json({ error: "El campo seleccion no es JSON válido" }, { status: 400 });
    }
  }

  const gruposAImportar = grupos
    .map((grupo, i) => ({ grupo, sel: seleccion[i] }))
    .filter(({ sel }) => !sel || sel.incluir);

  if (gruposAImportar.length === 0) {
    return NextResponse.json({ error: "No elegiste ningún módulo para crear" }, { status: 422 });
  }

  const totalFilas = gruposAImportar.reduce((suma, { grupo }) => suma + grupo.filas.length, 0);
  if (totalFilas > MAX_FILAS_IMPORTACION) {
    return NextResponse.json(
      { error: `En total son ${totalFilas.toLocaleString("es-PE")} filas y el máximo por importación es ${MAX_FILAS_IMPORTACION.toLocaleString("es-PE")}. Divide el archivo en partes.` },
      { status: 422 }
    );
  }

  // Dividir/separar reemplaza 1 módulo por 2 (Ventas + Compras): +1 neto por cada
  // grupo así. Cliente/Proveedor/Categoría también crean su propia tabla maestra
  // como efecto secundario (ver crearMaestroYEnlazar/crearMaestroCategoriaYEnlazar
  // más abajo) -- antes NO se contaban acá, así que una carga con esas columnas
  // podía superar el tope real sin que este chequeo lo viera venir. Mismo criterio
  // por grupo que usa la creación real: dividir separa Cliente (lado Ventas) de
  // Proveedor (lado Compras) en 2 maestros posibles; cualquier otro camino junta
  // ambos roles en 1 sola maestra (Clientes o Proveedores, nunca las dos a la vez
  // en la misma tabla). Categoría es una maestra COMPARTIDA entre todo lo que se
  // está por crear en este request, así que suma como máximo +1 en total, no por grupo.
  let hayCategoria = false;
  const maestrosPorGrupo = gruposAImportar.reduce((suma, { sel }) => {
    const roles = new Set((sel?.columnas ?? []).map((c) => c.rol));
    if (roles.has("categoria")) hayCategoria = true;
    if (sel?.dividir) return suma + (roles.has("cliente") ? 1 : 0) + (roles.has("proveedor") ? 1 : 0);
    return suma + (roles.has("cliente") || roles.has("proveedor") ? 1 : 0);
  }, 0);
  // Un grupo cuyo destino es un módulo YA EXISTENTE (acoplar) no crea un
  // dataset nuevo ahí -- se descuenta del conteo de arriba, grupo por grupo.
  const esNuevo = (destino: string | undefined) => !destino || destino === "nuevo";
  const modulosNuevos =
    gruposAImportar.reduce((suma, { sel }) => {
      if (sel?.dividir || sel?.separar) {
        return suma + (esNuevo(sel?.destinoVentas) ? 1 : 0) + (esNuevo(sel?.destinoCompras) ? 1 : 0);
      }
      return suma + (esNuevo(sel?.destinoNormal) ? 1 : 0);
    }, 0) +
    gruposAImportar.filter(({ sel }) => (sel?.catalogo === "stock" && esNuevo(sel?.destinoStock)) || (sel?.catalogo === "servicios" && esNuevo(sel?.destinoServicios))).length +
    maestrosPorGrupo +
    (hayCategoria ? 1 : 0);
  const { actuales: modulosActuales, limite } = await limiteModulos(supabase, empresaId);
  if (modulosActuales + modulosNuevos > limite) {
    return NextResponse.json(
      { error: `Tu plan permite hasta ${limite} módulos y ya tienes ${modulosActuales}. Esto crearía ${modulosNuevos} más. Borra algún módulo que no uses, o activa el plan pago para hasta 30.` },
      { status: 422 }
    );
  }

  // Declarado afuera del try para poder devolverlo en el catch si algo revienta
  // a mitad de camino (ej. un blip de red entre tantas llamadas async seguidas):
  // mejor decir qué sí se alcanzó a crear que un 500 genérico sin pistas.
  const creados: { datasetId: string; nombre: string; hojas: string[]; filasImportadas: number }[] = [];

  try {
  // --- Pasada 1: mirar TODO lo que se va a importar junto, antes de crear nada ---
  // Cada grupo se resuelve una sola vez (columnas editadas, si se divide, a qué
  // tipo clasifica) para no repetir ese trabajo entre la pasada de "juntar
  // precios/stock de cualquier pestaña" y la de crear los módulos.
  const avisos: string[] = [];
  const infosBase = [];
  for (const { grupo, sel } of gruposAImportar) {
    const columnas = columnasEditadas(grupo, sel);
    let cTipo = sel?.dividir ? columnas.find((c) => c.rol === "tipo_movimiento") : undefined;
    let division = cTipo ? dividirVentasYCompras(grupo.filas, cTipo.key) : undefined;
    if (division && division.sinClasificar.length > 0) {
      const nombre = sel?.nombre?.trim() || grupo.hojas[0];

      // La herramienta no sabe a qué lado cae esta fila (el valor de Tipo no es
      // ni venta ni compra reconocida): en vez de solo avisar y descartarla, si
      // hay con qué comparar (al menos un lado ya tiene filas), se le pide a
      // Gemini que la clasifique usando de ejemplo lo que SÍ se reconoció en
      // esta misma hoja. Nunca se inventa sola -- si Gemini no está configurado,
      // falla, o de verdad no puede decidir, sigue el camino de siempre: avisar
      // y dejarla fuera.
      if (process.env.GEMINI_API_KEY && (division.ventas.length > 0 || division.compras.length > 0)) {
        try {
          const clasificaciones = await clasificarVentaCompraConIA(cTipo!.key, division.ventas, division.compras, division.sinClasificar);
          const quedanSinClasificar: Record<string, unknown>[] = [];
          const divisionActual = division;
          clasificaciones.forEach((tipo, i) => {
            const fila = divisionActual.sinClasificar[i];
            if (tipo === "venta") divisionActual.ventas.push(fila);
            else if (tipo === "compra") divisionActual.compras.push(fila);
            else quedanSinClasificar.push(fila);
          });
          const clasificadasPorIA = division.sinClasificar.length - quedanSinClasificar.length;
          division.sinClasificar = quedanSinClasificar;
          if (clasificadasPorIA > 0) {
            avisos.push(`${clasificadasPorIA} fila(s) de "${nombre}" no decían claramente si eran venta o compra -- Gemini las clasificó por contexto, revísalas.`);
          }
        } catch {
          // Gemini falló: se sigue abajo con el camino normal (avisar y dejar fuera)
        }
      }

      // Si NINGUNA fila cayó de ningún lado (ni venta ni compra, ni con la
      // ayuda de Gemini), la columna "Tipo" casi seguro no es un indicador de
      // venta/compra sino otra cosa (ej. "Tipo" de membresía/plan/producto)
      // que el detector de encabezados confundió -- seguir "dividiendo" acá
      // solo tira TODAS las filas al tacho con un aviso fácil de pasar por
      // alto (bug real reportado: un Excel entero cargaba con 0 registros).
      // Se abandona el split para este grupo y se carga como una sola tabla.
      if (division.ventas.length === 0 && division.compras.length === 0) {
        avisos.push(`"${nombre}" no se dividió en Ventas y Compras: la columna "${cTipo!.label}" no decía cuál era cuál, así que se cargó todo en un solo módulo.`);
        cTipo = undefined;
        division = undefined;
      } else if (division.sinClasificar.length > 0) {
        avisos.push(`${division.sinClasificar.length} fila(s) de "${nombre}" no decían claramente si eran venta o compra y se dejaron fuera.`);
      }
    }

    infosBase.push({
      grupo,
      sel,
      columnas,
      cTipo,
      division,
      tipo: tipoModulo(columnas.map((c) => c.rol), sel?.nombre?.trim() || grupo.hojas[0]),
      cProducto: columnas.find((c) => esRolProducto(c.rol)),
      cMonto: columnas.find((c) => c.rol === "monto"),
      cFecha: columnas.find((c) => c.rol === "fecha"),
      cCosto: columnas.find((c) => c.rol === "costo"),
      cCliente: columnas.find((c) => c.rol === "cliente"),
      cProveedor: columnas.find((c) => c.rol === "proveedor"),
      cCantidad: columnas.find((c) => c.rol === "cantidad"),
      cStock: columnas.find((c) => c.rol === "stock"),
    });
  }

  // Precios ya conocidos ANTES de separar nada: una pestaña entera de Compras, o
  // la mitad de compras de cualquier pestaña dividida por Tipo. Sirven para
  // completar el costo que le falte a una fila de "Separar" usando lo que ya se
  // sabe de OTRAS pestañas, además de lo que la propia hoja ya trae.
  const preciosConocidos = combinarPrecios(
    infosBase
      .filter((i) => i.cProducto && i.cMonto && (i.division || i.tipo === "compras"))
      .map((i) =>
        preciosDeCompra(i.division ? i.division!.compras : i.grupo.filas, i.cProducto!.key, i.cMonto!.key, i.cCantidad?.key)
      )
  );

  // Cada fila ya trae venta Y costo juntos (sin Tipo que las distinga): se arma
  // una venta y una compra por fila (ver separarVentaYCosto). Para que Compras
  // quede con la MISMA cantidad de filas que Ventas (todo lo vendido se compró
  // alguna vez), antes de separar se completa el costo que falte con el precio
  // de compra más reciente del mismo producto -- de esta misma hoja primero
  // (otro lote del mismo producto que sí trajo costo), y si no, de otra pestaña.
  const infos = infosBase.map((info) => {
    if (!info.sel?.separar || info.cTipo || !info.cMonto || !info.cCosto) return { ...info, separacion: undefined };

    if (info.cProducto) {
      const preciosDeEstaHoja = preciosDeCompra(info.grupo.filas, info.cProducto.key, info.cCosto.key, info.cCantidad?.key);
      const combinados = combinarPrecios([preciosConocidos, preciosDeEstaHoja]);
      completarCostos(info.grupo.filas, combinados, info.cProducto.key, info.cCosto.key);
    }

    const separacion = separarVentaYCosto(info.grupo.filas, {
      claveVenta: info.cMonto.key,
      claveCosto: info.cCosto.key,
      claveProducto: info.cProducto?.key,
      claveCliente: info.cCliente?.key,
      claveProveedor: info.cProveedor?.key,
      claveCantidad: info.cCantidad?.key,
      claveFecha: info.cFecha?.key,
    });
    return { ...info, separacion };
  });

  // Precio de compra más reciente por producto, juntando TODAS las fuentes del
  // archivo (ahora incluida la mitad de compras de "Separar") -- para completar
  // el costo de los módulos de Ventas normales más abajo.
  const mapasPrecios: Map<string, PrecioCompra>[] = [preciosConocidos];
  for (const info of infos) {
    if (info.separacion) mapasPrecios.push(preciosDeCompra(info.separacion.compras, "producto", "monto", "cantidad"));
  }
  const preciosGlobal = combinarPrecios(mapasPrecios);

  // Cantidad de stock por producto, de cualquier pestaña que tenga columna
  // Stock marcada -- independiente de si esa pestaña es de ventas o compras.
  const stockGlobal = new Map<string, number>();
  for (const info of infos) {
    if (!info.cProducto || !info.cStock) continue;
    const filasFuente = info.division ? [...info.division.ventas, ...info.division.compras] : info.grupo.filas;
    for (const [producto, cantidad] of cantidadesDeStock(filasFuente, info.cProducto.key, info.cStock.key)) {
      stockGlobal.set(producto, cantidad);
    }
  }

  // Precio por producto para el catálogo de Servicios (ver "catalogo" en
  // Seleccion/crearModuloServiciosSiPedido) -- de Monto (lo que cobra una
  // venta/membresía) o, si esta hoja no tiene Monto, de Costo (una hoja de
  // puras compras). Reusa cantidadesDeStock: es genérica, "último valor
  // numérico visto por producto", no exclusiva de Stock.
  const precioGlobal = new Map<string, number>();
  for (const info of infos) {
    const cValor = info.cMonto ?? info.cCosto;
    if (!info.cProducto || !cValor) continue;
    const filasFuente = info.division ? [...info.division.ventas, ...info.division.compras] : info.grupo.filas;
    for (const [producto, precio] of cantidadesDeStock(filasFuente, info.cProducto.key, cValor.key)) {
      precioGlobal.set(producto, precio);
    }
  }

  // Completa el costo de las ventas (de cualquier pestaña, dividida o no) con
  // los precios de compra juntados arriba -- antes de crear nada, para que el
  // flujo de caja de cada módulo ya salga bien desde la primera vez.
  if (preciosGlobal.size > 0) {
    for (const info of infos) {
      if (!info.cProducto) continue;
      if (info.division) {
        // Si la mitad de ventas no tiene columna de costo, la pasada 2 le agrega
        // una con key "costo" (igual que acá abajo) -- se completa con esa misma key.
        const claveCosto = info.cCosto?.key ?? "costo";
        completarCostos(info.division.ventas, preciosGlobal, info.cProducto.key, claveCosto);
      } else if (info.tipo === "ventas" && info.cCosto) {
        completarCostos(info.grupo.filas, preciosGlobal, info.cProducto.key, info.cCosto.key);
      }
    }
  }

  // --- Pasada 2: crear los módulos con todo ya resuelto ---
  for (const info of infos) {
    const { grupo, sel, columnas, cTipo, division, separacion } = info;
    const nombreDataset = sel?.nombre?.trim() || (grupo.hojas.length > 1 ? `${grupo.hojas[0]} y otras` : grupo.hojas[0]);
    const nombreVentas = sel?.nombreVentas?.trim() || `${nombreDataset} - Ventas`;
    const nombreCompras = sel?.nombreCompras?.trim() || `${nombreDataset} - Compras`;

    if (separacion) {
      // Columnas fijas: separarVentaYCosto ya normalizó las filas a estas keys
      // (producto/fecha/monto/cliente|proveedor/cantidad), sin importar cómo se
      // llamaban en el Excel original.
      const columnasVentas: Columna[] = [
        ...(info.cFecha ? [{ key: "fecha", label: "Fecha", tipo: "fecha" as const, rol: "fecha" as const, sospechosa: false }] : []),
        ...(info.cProducto ? [{ key: "producto", label: info.cProducto.label, tipo: "texto" as const, rol: "producto" as const, sospechosa: false }] : []),
        // Siempre va, aunque el origen no tuviera columna de Cliente (queda
        // vacía, se llena después a mano o al registrar una venta nueva).
        { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
        { key: "monto", label: info.cMonto?.label ?? "Venta", tipo: "numero", rol: "monto", sospechosa: false },
        { key: "cantidad", label: "Cantidad", tipo: "numero", rol: "cantidad", sospechosa: false },
      ];
      const columnasCompras: Columna[] = [
        ...(info.cFecha ? [{ key: "fecha", label: "Fecha", tipo: "fecha" as const, rol: "fecha" as const, sospechosa: false }] : []),
        ...(info.cProducto ? [{ key: "producto", label: info.cProducto.label, tipo: "texto" as const, rol: "producto" as const, sospechosa: false }] : []),
        // Siempre va, aunque el origen no tuviera proveedor (queda vacía, se
        // llena después a mano): sin esta columna, tipoModulo no tiene cómo
        // distinguir esta tabla de una de Ventas (las dos quedarían con
        // Producto+Monto nomás) y el ajuste de stock sumaría/restaría al revés.
        { key: "proveedor", label: "Proveedor", tipo: "texto", rol: "proveedor", sospechosa: false },
        { key: "monto", label: info.cCosto?.label ?? "Costo", tipo: "numero", rol: "monto", sospechosa: false },
        { key: "cantidad", label: "Cantidad", tipo: "numero", rol: "cantidad", sospechosa: false },
      ];

      let rVentas: { datasetId: string; columnas: Columna[] } | undefined;
      if (separacion.ventas.length > 0) {
        const r = await crearOAcoplar(supabase, empresaId, sel?.destinoVentas, nombreVentas, columnasVentas, separacion.ventas, avisos);
        if ("error" in r) return NextResponse.json({ error: r.error, creadosHastaAhora: creados }, { status: 500 });
        creados.push({ datasetId: r.datasetId, nombre: r.nombre, hojas: grupo.hojas, filasImportadas: r.filasImportadas });
        rVentas = r;
      }
      let rCompras: { datasetId: string; columnas: Columna[] } | undefined;
      if (separacion.compras.length > 0) {
        // Se llama "Compras" para que encaje con la estructura estándar de la
        // app (tipoModulo === "compras", Cuentas por pagar, Reportes, etc.) --
        // mismo nombre que el camino "dividir" por columna Tipo. Solo se crea
        // si el usuario marcó explícitamente un campo como "Costo" al revisar
        // la carga (`info.cCosto`, chequeado más arriba antes de armar `separacion`).
        const r = await crearOAcoplar(supabase, empresaId, sel?.destinoCompras, nombreCompras, columnasCompras, separacion.compras, avisos);
        if ("error" in r) return NextResponse.json({ error: r.error, creadosHastaAhora: creados }, { status: 500 });
        creados.push({ datasetId: r.datasetId, nombre: r.nombre, hojas: grupo.hojas, filasImportadas: r.filasImportadas });
        rCompras = r;
      }

      // Tablas maestras de Clientes/Proveedores: un nombre por fila distinta
      // encontrada, enlazadas desde la columna de Cliente/Proveedor recién
      // creada (o la que ya tenía el módulo existente, si se acopló ahí) --
      // así el registro manual elige de una lista (o crea uno nuevo al vuelo,
      // ver /api/records/[datasetId]). Si el destino ya tenía su propia tabla
      // enlazada, no se crea una nueva (ver crearMaestroSiNoEnlazado).
      const maestroClientes = await crearMaestroSiNoEnlazado(supabase, empresaId, rVentas, separacion.ventas, "cliente", "cliente", "Clientes");
      if (maestroClientes) creados.push({ ...maestroClientes, hojas: [] });
      if (info.cProveedor) {
        const maestroProveedores = await crearMaestroSiNoEnlazado(supabase, empresaId, rCompras, separacion.compras, "proveedor", "proveedor", "Proveedores");
        if (maestroProveedores) creados.push({ ...maestroProveedores, hojas: [] });
      }

      if (sel?.catalogo && info.cProducto) {
        const productos = valoresDistintos([...separacion.ventas, ...separacion.compras], "producto");
        const colProductoVentas = rVentas?.columnas.find((c) => esRolProducto(c.rol));
        const colProductoCompras = rCompras?.columnas.find((c) => esRolProducto(c.rol));
        const enlazar = [
          ...(rVentas && colProductoVentas ? [{ datasetId: rVentas.datasetId, columnaKey: colProductoVentas.key }] : []),
          ...(rCompras && colProductoCompras ? [{ datasetId: rCompras.datasetId, columnaKey: colProductoCompras.key }] : []),
        ];
        const r = sel.catalogo === "stock"
          ? sel.destinoStock && sel.destinoStock !== "nuevo"
            ? await acoplarStock(supabase, sel.destinoStock, productos, stockGlobal, enlazar, avisos)
            : await crearModuloStockSiPedido(supabase, empresaId, productos, stockGlobal, enlazar)
          : sel.destinoServicios && sel.destinoServicios !== "nuevo"
            ? await acoplarServicios(supabase, sel.destinoServicios, productos, precioGlobal, enlazar, avisos)
            : await crearModuloServiciosSiPedido(supabase, empresaId, productos, precioGlobal, enlazar);
        if (r) creados.push({ ...r, hojas: [] });
      }
      continue;
    }

    if (cTipo && division) {
      // La columna de tipo no viaja a ninguno de los dos módulos: ya quedó
      // implícita en a cuál fue a parar cada fila.
      const sinTipo = columnas.filter((c) => c.key !== cTipo.key);
      // La misma columna de "contraparte" significa Cliente en la mitad de Ventas
      // y Proveedor en la de Compras -- se reasigna el rol, nunca se duplica la
      // columna. Se reasigna EN AMBOS SENTIDOS: si la hoja mezclaba Ventas y
      // Compras, sugerirRoles ya le puso un rol a esa columna ANTES de dividir
      // (por ejemplo "proveedor", si el encabezado decía "Cliente/Proveedor") --
      // sin este mapeo en los dos sentidos, la mitad de Ventas se quedaba con rol
      // "proveedor" sin corregir, y tipoModulo() la clasificaba como compras.
      let columnasVentas = sinTipo.map((c) => (c.rol === "proveedor" ? { ...c, rol: "cliente" as const } : c));
      if (!info.cCosto) columnasVentas = [...columnasVentas, { key: "costo", label: "Costo", tipo: "numero", rol: "costo", sospechosa: false }];
      // Siempre va una columna de Cliente en Ventas, aunque el origen no la
      // tuviera (queda vacía, se llena después a mano o al registrar una venta).
      if (!columnasVentas.some((c) => c.rol === "cliente")) {
        columnasVentas = [...columnasVentas, { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false }];
      }
      let columnasCompras = sinTipo.map((c) => (c.rol === "cliente" ? { ...c, rol: "proveedor" as const } : c));
      // Si el origen no tenía columna de contraparte, Compras y Ventas quedarían
      // con los mismos roles (Producto+Monto) y tipoModulo no podría distinguirlas
      // -- se agrega una Proveedor vacía solo para que la clasificación (y el
      // ajuste de stock, que depende de ella) no se confundan.
      if (!columnasCompras.some((c) => c.rol === "proveedor")) {
        columnasCompras = [...columnasCompras, { key: "proveedor", label: "Proveedor", tipo: "texto", rol: "proveedor", sospechosa: false }];
      }

      let rVentas: { datasetId: string; columnas: Columna[] } | undefined;
      if (division.ventas.length > 0) {
        const r = await crearOAcoplar(supabase, empresaId, sel?.destinoVentas, nombreVentas, columnasVentas, division.ventas, avisos);
        if ("error" in r) return NextResponse.json({ error: r.error, creadosHastaAhora: creados }, { status: 500 });
        creados.push({ datasetId: r.datasetId, nombre: r.nombre, hojas: grupo.hojas, filasImportadas: r.filasImportadas });
        rVentas = r;
      }
      let rCompras: { datasetId: string; columnas: Columna[] } | undefined;
      if (division.compras.length > 0) {
        const r = await crearOAcoplar(supabase, empresaId, sel?.destinoCompras, nombreCompras, columnasCompras, division.compras, avisos);
        if ("error" in r) return NextResponse.json({ error: r.error, creadosHastaAhora: creados }, { status: 500 });
        creados.push({ datasetId: r.datasetId, nombre: r.nombre, hojas: grupo.hojas, filasImportadas: r.filasImportadas });
        rCompras = r;
      }

      const cClienteVentas = columnasVentas.find((c) => c.rol === "cliente");
      if (cClienteVentas) {
        const maestro = await crearMaestroSiNoEnlazado(supabase, empresaId, rVentas, division.ventas, cClienteVentas.key, "cliente", "Clientes");
        if (maestro) creados.push({ ...maestro, hojas: [] });
      }
      const cProveedorCompras = columnasCompras.find((c) => c.rol === "proveedor");
      if (cProveedorCompras) {
        const maestro = await crearMaestroSiNoEnlazado(supabase, empresaId, rCompras, division.compras, cProveedorCompras.key, "proveedor", "Proveedores");
        if (maestro) creados.push({ ...maestro, hojas: [] });
      }

      const objetivosCategoria: { destino: { datasetId: string; columnas: Columna[] } | undefined; filas: Record<string, unknown>[]; claveOrigen: string }[] = [];
      const cCategoriaVentas = columnasVentas.find((c) => c.rol === "categoria");
      if (cCategoriaVentas) objetivosCategoria.push({ destino: rVentas, filas: division.ventas, claveOrigen: cCategoriaVentas.key });
      const cCategoriaCompras = columnasCompras.find((c) => c.rol === "categoria");
      if (cCategoriaCompras) objetivosCategoria.push({ destino: rCompras, filas: division.compras, claveOrigen: cCategoriaCompras.key });
      const maestroCategoria = await crearMaestroCategoriaSiNoEnlazado(supabase, empresaId, objetivosCategoria);
      if (maestroCategoria) creados.push({ ...maestroCategoria, hojas: [] });

      if (sel?.catalogo && info.cProducto) {
        const productos = valoresDistintos([...division.ventas, ...division.compras], info.cProducto.key);
        const colProductoVentas = rVentas?.columnas.find((c) => esRolProducto(c.rol));
        const colProductoCompras = rCompras?.columnas.find((c) => esRolProducto(c.rol));
        const enlazar = [
          ...(rVentas && colProductoVentas ? [{ datasetId: rVentas.datasetId, columnaKey: colProductoVentas.key }] : []),
          ...(rCompras && colProductoCompras ? [{ datasetId: rCompras.datasetId, columnaKey: colProductoCompras.key }] : []),
        ];
        const r = sel.catalogo === "stock"
          ? sel.destinoStock && sel.destinoStock !== "nuevo"
            ? await acoplarStock(supabase, sel.destinoStock, productos, stockGlobal, enlazar, avisos)
            : await crearModuloStockSiPedido(supabase, empresaId, productos, stockGlobal, enlazar)
          : sel.destinoServicios && sel.destinoServicios !== "nuevo"
            ? await acoplarServicios(supabase, sel.destinoServicios, productos, precioGlobal, enlazar, avisos)
            : await crearModuloServiciosSiPedido(supabase, empresaId, productos, precioGlobal, enlazar);
        if (r) creados.push({ ...r, hojas: [] });
      }
      continue;
    }

    // Toda tabla de Ventas lleva columna de Cliente, aunque el origen no la
    // tuviera (queda vacía, se llena después a mano o al registrar una venta).
    const columnasFinal =
      info.tipo === "ventas" && !columnas.some((c) => c.rol === "cliente")
        ? [...columnas, { key: "cliente", label: "Cliente", tipo: "texto" as const, rol: "cliente" as const, sospechosa: false }]
        : columnas;

    // destinoNormal es lo único que el cliente llena cuando arma la selección
    // SIN dividir -- pero si el cliente SÍ armó un split (dividir/separar) y
    // este grupo cayó acá porque el safety-net de arriba lo abandonó (ninguna
    // fila clasificó como venta/compra real), destinoNormal se quedó en
    // "nuevo" aunque destinoVentas/destinoCompras ya apuntaran a un módulo
    // existente -- bug real reportado (seguía creando "Membresías (2)" en vez
    // de cargar en la Membresías ya creada). Se usa cualquiera de los 3 que
    // de verdad apunte a un módulo existente -- NO se filtra por info.tipo:
    // si durante la revisión el usuario le cambió el rol a una columna clave
    // (ej. "Monto" marcado como "Categoría" por error), info.tipo puede salir
    // "otro" aunque el destino preseleccionado siga siendo válido, y filtrar
    // por tipo lo descartaba igual (mismo bug, otra forma de llegar a él).
    const esNuevoLocal = (d?: string) => !d || d === "nuevo";
    const destinoSingle = !esNuevoLocal(sel?.destinoNormal)
      ? sel!.destinoNormal
      : !esNuevoLocal(sel?.destinoVentas)
        ? sel!.destinoVentas
        : !esNuevoLocal(sel?.destinoCompras)
          ? sel!.destinoCompras
          : sel?.destinoNormal;

    const r = await crearOAcoplar(supabase, empresaId, destinoSingle, nombreDataset, columnasFinal, grupo.filas, avisos);
    if ("error" in r) return NextResponse.json({ error: r.error, creadosHastaAhora: creados }, { status: 500 });
    creados.push({ datasetId: r.datasetId, nombre: r.nombre, hojas: grupo.hojas, filasImportadas: r.filasImportadas });

    // Tabla maestra de Clientes/Proveedores -- mismo criterio que en los otros
    // dos caminos (dividir por Tipo, separar), ver crearMaestroSiNoEnlazado.
    const cContraparte = columnasFinal.find((c) => c.rol === "cliente" || c.rol === "proveedor");
    if (cContraparte) {
      const rolContraparte = cContraparte.rol === "cliente" ? "cliente" : "proveedor";
      const nombreTabla = rolContraparte === "cliente" ? "Clientes" : "Proveedores";
      const maestro = await crearMaestroSiNoEnlazado(supabase, empresaId, r, grupo.filas, cContraparte.key, rolContraparte, nombreTabla);
      if (maestro) creados.push({ ...maestro, hojas: [] });
    }

    // Tabla maestra de Categorías -- mismo criterio que Clientes/Proveedores.
    const cCategoria = columnasFinal.find((c) => c.rol === "categoria");
    if (cCategoria) {
      const maestroCategoria = await crearMaestroCategoriaSiNoEnlazado(supabase, empresaId, [
        { destino: r, filas: grupo.filas, claveOrigen: cCategoria.key },
      ]);
      if (maestroCategoria) creados.push({ ...maestroCategoria, hojas: [] });
    }

    // Catálogo opcional (Stock o Servicios, ver "catalogo"): Producto (enlazado
    // al producto de este módulo) + Cantidad/Precio, una fila por cada producto
    // distinto que aparece en lo que se acaba de importar. Para Stock, si
    // alguna pestaña traía una columna Stock real para ese producto se usa esa
    // cantidad (si no, 0); para Servicios, el precio sale de Monto/Costo.
    if (sel?.catalogo && info.cProducto) {
      const productos = valoresDistintos(grupo.filas, info.cProducto.key);
      const colProducto = r.columnas.find((c) => esRolProducto(c.rol));
      const enlazar = colProducto ? [{ datasetId: r.datasetId, columnaKey: colProducto.key }] : [];
      const catalogo = sel.catalogo === "stock"
        ? sel.destinoStock && sel.destinoStock !== "nuevo"
          ? await acoplarStock(supabase, sel.destinoStock, productos, stockGlobal, enlazar, avisos)
          : await crearModuloStockSiPedido(supabase, empresaId, productos, stockGlobal, enlazar)
        : sel.destinoServicios && sel.destinoServicios !== "nuevo"
          ? await acoplarServicios(supabase, sel.destinoServicios, productos, precioGlobal, enlazar, avisos)
          : await crearModuloServiciosSiPedido(supabase, empresaId, productos, precioGlobal, enlazar);
      if (catalogo) creados.push({ ...catalogo, hojas: [] });
    }
  }

  return NextResponse.json({ tablas: creados, hojasOmitidas, avisos });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "No se pudo completar la importación", creadosHastaAhora: creados },
      { status: 500 }
    );
  }
}
