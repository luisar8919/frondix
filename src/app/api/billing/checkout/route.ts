import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { crearSuscripcionConTarjeta, crearCargoYape } from "@/lib/culqi";
import { MONTO_CENTIMOS_POR_CICLO } from "@/lib/suscripcion";

export async function POST(req: NextRequest) {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !user.email) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { empresaId, metodo, token, ciclo } = await req.json();
  if (!empresaId || !token || !["tarjeta", "yape"].includes(metodo)) {
    return NextResponse.json({ error: "Faltan datos: empresaId, metodo (tarjeta|yape), token" }, { status: 400 });
  }

  // Sin esto, cualquier cuenta logueada podía activar el plan pago de una
  // empresa ajena pagando con su propia tarjeta/Yape (el empresaId ni siquiera
  // es secreto, aparece en el link del catálogo público) -- mismo chequeo que
  // ya usa /api/billing/activar-prueba.
  const { data: miMembresia } = await supabase
    .from("miembros")
    .select("rol")
    .eq("empresa_id", empresaId)
    .eq("user_id", user.id)
    .single();
  if (!miMembresia || !["dueno", "admin"].includes(miMembresia.rol)) {
    return NextResponse.json({ error: "No tienes permiso para cambiar el plan de esta empresa" }, { status: 403 });
  }

  // El monto NUNCA sale de lo que mande el navegador -- siempre de esta tabla
  // fija, para que nadie pueda mandar un monto menor y pagar de menos.
  const montoCentimos = MONTO_CENTIMOS_POR_CICLO[ciclo === "anual" ? "anual" : "mensual"];

  // La tabla suscripciones no tiene policy de insert/update para el usuario (solo
  // el servidor la escribe, ver schema.sql) — el cliente de sesión no puede
  // guardar el pago aunque Culqi lo haya aprobado. Se usa el cliente de servicio.
  const admin = crearClienteAdmin();

  try {
    if (metodo === "tarjeta") {
      // Plan anual solo si ya se creó en Culqi (CULQI_PLAN_ID_ANUAL) -- sin esa
      // variable, cae al plan mensual de siempre, nunca rompe el checkout.
      const planId = ciclo === "anual" && process.env.CULQI_PLAN_ID_ANUAL ? process.env.CULQI_PLAN_ID_ANUAL : process.env.CULQI_PLAN_ID_MENSUAL!;
      const { customerId, subscriptionId } = await crearSuscripcionConTarjeta(user.email, token, planId);
      const { error } = await admin.from("suscripciones").upsert({
        empresa_id: empresaId,
        culqi_customer_id: customerId,
        culqi_subscription_id: subscriptionId,
        estado: "activa",
        prueba_hasta: null, // ya paga de verdad, no depende de la fecha de prueba
      }, { onConflict: "empresa_id" });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, tipo: "suscripcion_automatica" });
    }

    // Yape: cargo único de este mes; no queda suscripción recurrente automática.
    await crearCargoYape(user.email, token, montoCentimos);
    const { error } = await admin.from("suscripciones").upsert({
      empresa_id: empresaId,
      estado: "activa",
      prueba_hasta: null,
    }, { onConflict: "empresa_id" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, tipo: "cargo_manual_mensual" });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Error de pago" }, { status: 402 });
  }
}
