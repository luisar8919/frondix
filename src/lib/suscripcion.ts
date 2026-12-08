import type { SupabaseClient } from "@supabase/supabase-js";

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
