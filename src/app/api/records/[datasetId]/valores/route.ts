import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { rolRestringido, rolEnEmpresa } from "@/lib/permisos";
import { claveValida } from "@/lib/enlaces";
import { tipoModulo } from "@/lib/roles";
import type { Columna } from "@/lib/excel-parser";
import { esStock, esMenu, insumosAlcanzan } from "@/lib/stock";
import { leerTodasLasFilas } from "@/lib/paginacion";

// Valores distintos de una columna: sirven de lista de opciones para las columnas
// enlazadas. Se leen por páginas (Supabase corta en 1000 filas) hasta un tope.

export async function GET(req: NextRequest, { params }: { params: Promise<{ datasetId: string }> }) {
  const { datasetId } = await params;
  const columna = req.nextUrl.searchParams.get("columna");
  if (!claveValida(columna)) return NextResponse.json({ error: "Columna inválida" }, { status: 400 });

  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });

  // Si este dataset (típicamente un Stock) tiene columnas de precio, se
  // devuelven junto a los valores -- así DynamicForm puede autocompletar el
  // Monto al elegir un producto existente (ver componente), sin otro viaje
  // al servidor por cada selección.
  const { data: ds } = await supabase.from("datasets").select("columnas, nombre, empresa_id").eq("id", datasetId).single();
  const dsColumnas = (ds?.columnas as Columna[] | undefined) ?? [];
  // Segunda capa de defensa (la primera es que /api/datasets ya no le
  // muestra el id de Compras a un vendedor): este endpoint no distinguía
  // rol, así que un vendedor que de algún otro modo tuviera el datasetId de
  // Compras podía pedir acá el "monto" (costo real) de cada producto.
  if (ds && rolRestringido(rolEnEmpresa(sesion.empresas, ds.empresa_id)) && tipoModulo(dsColumnas.map((c) => c.rol), ds.nombre) === "compras") {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }
  // rol "precio" (Menú de restaurante, ver esMenu en stock.ts) es el mismo
  // "precio general" que ya cubría "monto" para un Stock real -- un módulo
  // nunca va a tener los dos roles juntos (monto lo clasificaría como Ventas).
  const cGeneral = dsColumnas.find((c) => c.rol === "monto" || c.rol === "precio");
  const cMayorista = dsColumnas.find((c) => c.rol === "precio_mayorista");
  const cMinorista = dsColumnas.find((c) => c.rol === "precio_minorista");
  const hayPrecios = !!(cGeneral || cMayorista || cMinorista);
  // Si este dataset también tiene un código de barras/SKU (rol "codigo"), se
  // devuelve el mapa código->valor para que el Punto de Venta pueda, al
  // escanear, encontrar el producto sin que el cajero lo busque en la grilla.
  const cCodigo = dsColumnas.find((c) => c.rol === "codigo");
  const hayCodigo = !!cCodigo;
  // Si el dataset enlazado es un Stock de verdad (ver esStock, misma regla
  // que usa el resto del proyecto: columna "producto" + clave "cantidad"),
  // se devuelve también cuánto queda de cada producto -- el Punto de Venta
  // lo usa para apagar los que ya no tienen stock, en vez de dejarlos
  // tocables como si quedara.
  const esStockDataset = esStock(dsColumnas);
  // Si el dataset enlazado es un Menú (rol "producto" + rol "composicion",
  // ver esMenu en stock.ts -- ej. un masaje con "Líquido de masajes:1" como
  // receta), cada producto puede tener insumos propios que SÍ son inventario
  // real en otro módulo de Stock. "cantidad" no existe en un Menú (por eso
  // esStockDataset es false acá), así que el aviso/bloqueo de la grilla
  // depende en cambio de si esos insumos alcanzan -- ver más abajo.
  const cComposicion = dsColumnas.find((c) => c.rol === "composicion");
  const esMenuDataset = esMenu(dsColumnas);

  const distintos = new Set<string>();
  const precios: Record<string, { general?: number; mayorista?: number; minorista?: number }> = {};
  const codigos: Record<string, string> = {};
  const cantidades: Record<string, number> = {};
  const composiciones: Record<string, string> = {};

  const seleccionCompleta = hayPrecios || hayCodigo || esStockDataset || esMenuDataset;
  let filas: ({ data: Record<string, unknown> } | { v: string | null })[];
  try {
    // Bug real encontrado probando el Punto de Venta: sin este filtro, un
    // producto borrado (papelera, eliminado_en != null) seguía apareciendo
    // en la grilla y en el mapa de cantidades -- el GET normal de /records sí
    // excluye la papelera por defecto, acá faltaba el mismo filtro.
    filas = await leerTodasLasFilas((desde, hasta) =>
      supabase.from("records").select(seleccionCompleta ? "data" : `v:data->>${columna}`).eq("dataset_id", datasetId).is("eliminado_en", null).order("id").range(desde, hasta)
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo leer el módulo" }, { status: 500 });
  }

  if (seleccionCompleta) {
    for (const fila of filas as { data: Record<string, unknown> }[]) {
      const v = String(fila.data[columna] ?? "").trim();
      if (!v) continue;
      distintos.add(v);
      const p: { general?: number; mayorista?: number; minorista?: number } = {};
      if (cGeneral) { const n = Number(fila.data[cGeneral.key]); if (Number.isFinite(n)) p.general = n; }
      if (cMayorista) { const n = Number(fila.data[cMayorista.key]); if (Number.isFinite(n)) p.mayorista = n; }
      if (cMinorista) { const n = Number(fila.data[cMinorista.key]); if (Number.isFinite(n)) p.minorista = n; }
      if (Object.keys(p).length) precios[v] = p;
      if (cCodigo) {
        const codigo = String(fila.data[cCodigo.key] ?? "").trim();
        if (codigo) codigos[codigo] = v;
      }
      if (esStockDataset) {
        const n = Number(fila.data.cantidad);
        if (Number.isFinite(n)) cantidades[v] = n;
      }
      if (cComposicion) {
        const receta = String(fila.data[cComposicion.key] ?? "").trim();
        if (receta) composiciones[v] = receta;
      }
    }
  } else {
    for (const fila of filas as { v: string | null }[]) {
      const v = fila.v?.trim();
      if (v) distintos.add(v);
    }
  }

  // Por cada producto del Menú con receta, ¿alcanza el Stock real de la
  // empresa para sus insumos? Mismo criterio que dispatchDescontarInsumosMenu
  // (stock.ts): el PRIMER dataset de la empresa que "parece" Stock real.
  // Solo se calcula si hay al menos una receta -- la mayoría de productos de
  // un Menú/servicio no tienen insumos cargados (opcional por ítem).
  const insumosOk: Record<string, boolean> = {};
  // Stock REAL disponible de cada insumo (nombre -> cantidad) -- además de
  // bloquear/avisar en la grilla (insumosOk, de siempre), el Punto de Venta
  // lo usa para validar en vivo la ventana de "confirmar insumos antes de
  // vender" (ver Columna.confirmarInsumos): si el vendedor edita una cantidad
  // por encima de lo que de verdad hay, no puede agregarla al carrito.
  const cantidadesInsumos: Record<string, number> = {};
  if (ds && Object.keys(composiciones).length > 0) {
    const { data: datasets } = await supabase.from("datasets").select("id, columnas").eq("empresa_id", ds.empresa_id);
    const stockReal = (datasets ?? []).find((d) => esStock(d.columnas as Columna[]));
    const cProductoStock = stockReal ? (stockReal.columnas as Columna[]).find((c) => c.rol === "producto") : undefined;
    if (stockReal && cProductoStock) {
      const filasStock = await leerTodasLasFilas((desde, hasta) =>
        supabase.from("records").select("data").eq("dataset_id", stockReal.id).is("eliminado_en", null).order("id").range(desde, hasta)
      ) as { data: Record<string, unknown> }[];
      for (const fila of filasStock) {
        const nombre = String(fila.data[cProductoStock.key] ?? "").trim();
        const n = Number(fila.data.cantidad);
        if (nombre && Number.isFinite(n)) cantidadesInsumos[nombre] = n;
      }
    }
    for (const [producto, receta] of Object.entries(composiciones)) {
      // Sin Stock real configurado todavía: no se puede confirmar que alcanza,
      // pero tampoco hay forma de saber que falta -- no bloquea (mismo
      // criterio "mejor esfuerzo" que el resto de este módulo).
      insumosOk[producto] = !stockReal || insumosAlcanzan(receta, cantidadesInsumos);
    }
  }

  return NextResponse.json({
    valores: [...distintos].sort((a, b) => a.localeCompare(b, "es")),
    precios,
    codigos,
    cantidades,
    insumosOk,
    recetas: composiciones,
    cantidadesInsumos,
    // Dataset-wide (una sola columna "composicion" por Menú/servicio, ver
    // esMenu en stock.ts): si está activo, el Punto de Venta debe abrir una
    // ventana a confirmar/editar insumos antes de vender en vez de descontar
    // la receta en silencio -- ver Columna.confirmarInsumos.
    confirmarInsumosAntes: !!cComposicion?.confirmarInsumos,
  });
}
