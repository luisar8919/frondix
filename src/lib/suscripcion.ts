import type { SupabaseClient } from "@supabase/supabase-js";

// Única fuente de verdad del precio real (en céntimos, lo que de verdad cobra
// Culqi) -- compartida entre el checkout (cliente, solo para mostrarlo) y
// /api/billing/checkout (servidor, que es quien de verdad decide cuánto
// cobrar). Antes el servidor confiaba en el `montoCentimos` que mandaba el
// propio navegador para el cargo por Yape -- cualquiera podía mandar un monto
// menor y pagar de menos. El pago con tarjeta ya estaba bien (usa un planId
// fijo de Culqi, nunca un monto del cliente).
export type Ciclo = "mensual" | "anual";
export const MONTO_CENTIMOS_POR_CICLO: Record<Ciclo, number> = { mensual: 50 * 100, anual: 500 * 100 };

// Gratis: tablas y filas ilimitadas, un solo usuario, sin WhatsApp.
// Pago: lo que agregamos aquí — invitar gente y mandar WhatsApp.
//
// Toda empresa nueva arranca en plan gratis (estado "pendiente", sin
// prueba_hasta -- ver /api/empresas/create); el mes de prueba gratis del
// plan pago NO es automático, se activa a pedido (un solo click, sin tarjeta,
// ver /api/billing/activar-prueba) la primera vez que el usuario intenta
// crear algo que lo requiere (ej. una plantilla del catálogo en
// /dashboard/modulos/nuevo). Mientras prueba_hasta no haya pasado,
// estado="activa" cuenta como plan pago aunque nunca haya pagado. Al pagar
// de verdad (checkout o webhook de Culqi), prueba_hasta se limpia (null) y
// queda activa sin fecha límite.
export async function tieneSuscripcionActiva(
  supabase: SupabaseClient,
  empresaId: string
): Promise<boolean> {
  const { data } = await supabase
    .from("suscripciones")
    .select("estado, prueba_hasta")
    .eq("empresa_id", empresaId)
    .single();
  if (data?.estado !== "activa") return false;
  return !data.prueba_hasta || new Date(data.prueba_hasta) > new Date();
}
