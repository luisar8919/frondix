import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { rolRestringido, rolEnEmpresa } from "@/lib/permisos";
import { ventasPrometidas, resolverVentaPrometida } from "@/lib/ventasPrometidas";

export async function GET() {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });
  if (rolRestringido(rolEnEmpresa(sesion.empresas, sesion.empresaId))) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }

  try {
    const ventas = await ventasPrometidas(supabase, sesion.empresaId);
    return NextResponse.json({ ventas });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudieron calcular las ventas prometidas" }, { status: 500 });
  }
}

// Marca una venta prometida como ya resuelta (el cliente ya recibió el
// producto). `records` está scopeado por RLS a datasets de la propia empresa
// (ver schema.sql), así que basta con el cliente de sesión -- sin admin.
export async function PATCH(req: NextRequest) {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });
  if (rolRestringido(rolEnEmpresa(sesion.empresas, sesion.empresaId))) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }

  const { datasetId, recordId } = await req.json().catch(() => ({}));
  if (!datasetId || !recordId) return NextResponse.json({ error: "Faltan datos: datasetId, recordId" }, { status: 400 });

  try {
    await resolverVentaPrometida(supabase, datasetId, recordId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo resolver la venta" }, { status: 500 });
  }
}
