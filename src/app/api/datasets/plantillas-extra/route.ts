import { NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import {
  CATEGORIAS_MODULOS, PLANTILLAS_EXTRA, PREGUNTAS_POR_CATEGORIA, TIPOS_NEGOCIO_POR_CATEGORIA,
  CLAVES_ADMITEN_CREDITO, plantillaVentas, plantillaCompras, plantillaStock, descripcionReglaSugerida, reglaExcluirCancelado,
  COLUMNA_SALDO_PENDIENTE, COLUMNA_METODO_PAGO, COLUMNA_FECHA_VENCIMIENTO_STOCK, COLUMNAS_DELIVERY_VENTAS,
} from "@/lib/plantillasModulo";

// Mismo criterio de categoriaOfreceStock() en dashboard/modulos/nuevo/page.tsx
// -- reimplementado acá (no exportado desde plantillasModulo.ts) para que la
// app nativa no tenga que portar esta regla a Kotlin.
const CATEGORIAS_CON_STOCK = new Set(["stock_local", "produccion"]);
function categoriaOfreceStock(clave: string): boolean {
  return CATEGORIAS_CON_STOCK.has(clave) || PLANTILLAS_EXTRA.some((p) => p.categoria === clave && (p.clave === "servicios_insumos" || p.clave === "menu"));
}

// Catálogo de módulos listos para usar más allá de Ventas/Compras (ver
// PLANTILLAS_EXTRA) y sus categorías por tipo de negocio (CATEGORIAS_MODULOS):
// lo consume tanto /dashboard/modulos/nuevo (web) como la app nativa, para no
// duplicar a mano la definición de columnas en Kotlin. Ampliado para que la
// app nativa también pueda replicar el "modo lote" del onboarding (ver
// /auth/completar + /dashboard/modulos/nuevo?categoria=): manda ya armadas
// las columnas base de Ventas/Compras/Stock, los tipos de negocio y preguntas
// por rubro, y qué plantillas admiten regla sugerida / crédito -- así Kotlin
// solo arma la UI y el payload final de /api/datasets/crear, sin reescribir
// ninguna regla de negocio.
export async function GET() {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  return NextResponse.json({
    categorias: CATEGORIAS_MODULOS.map((c) => ({
      clave: c.clave, titulo: c.titulo, descripcion: c.descripcion,
      ventasPorDefecto: c.ventasPorDefecto, comprasPorDefecto: c.comprasPorDefecto,
      ofreceStock: categoriaOfreceStock(c.clave),
    })),
    plantillas: PLANTILLAS_EXTRA.map((p) => ({
      clave: p.clave, nombre: p.nombre, descripcion: p.descripcion, categoria: p.categoria, columnas: p.columnas(),
      // El cliente (nativo o web) solo decide si el checkbox va marcado o no
      // -- la regla en sí viaja ya armada, nunca se reconstruye a mano fuera
      // de plantillasModulo.ts.
      reglaSugerida: p.reglasSugeridas?.() ?? null,
      reglaDescripcion: descripcionReglaSugerida(p),
      admiteCredito: CLAVES_ADMITEN_CREDITO.has(p.clave),
    })),
    tiposNegocioPorCategoria: TIPOS_NEGOCIO_POR_CATEGORIA,
    preguntasPorCategoria: PREGUNTAS_POR_CATEGORIA,
    columnasVentas: plantillaVentas(),
    columnasCompras: plantillaCompras(),
    columnasStock: plantillaStock(),
    columnaSaldoPendiente: COLUMNA_SALDO_PENDIENTE,
    columnaMetodoPago: COLUMNA_METODO_PAGO,
    columnaFechaVencimientoStock: COLUMNA_FECHA_VENCIMIENTO_STOCK,
    columnasDeliveryVentas: COLUMNAS_DELIVERY_VENTAS,
    // Regla ya armada para cuando se crea Ventas con la pregunta genérica
    // "¿Recibes pedidos por WhatsApp o haces reparto a domicilio?" marcada
    // (ver PREGUNTA_DELIVERY_VENTAS) -- mismo motivo que Delivery como módulo
    // aparte: un pedido cancelado no debe sumar como ingreso real en Reportes.
    reglaDeliveryVentas: reglaExcluirCancelado("Cancelado"),
  });
}
