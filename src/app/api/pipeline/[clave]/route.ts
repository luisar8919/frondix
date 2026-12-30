import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { rolRestringido, rolEnEmpresa } from "@/lib/permisos";
import { ETAPAS } from "@/lib/pipeline";

// Cambia la etapa de un cliente/prospecto. Si es la primera vez que se le toca
// la etapa a un cliente que YA existe en Ventas, esto crea la fila (antes su
// etapa "cliente" era implícita, ahora queda guardada explícitamente).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ clave: string }> }) {
  const { clave } = await params;
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });
  if (rolRestringido(rolEnEmpresa(sesion.empresas, sesion.empresaId))) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }

  const { etapa, nombre, vendedorId } = await req.json().catch(() => ({}));
  if (!ETAPAS.includes(etapa)) return NextResponse.json({ error: "Etapa inválida" }, { status: 400 });
  if (typeof nombre !== "string" || !nombre.trim()) return NextResponse.json({ error: "Falta el nombre" }, { status: 400 });
  if (vendedorId !== undefined && vendedorId !== null && typeof vendedorId !== "string") {
    return NextResponse.json({ error: "vendedorId inválido" }, { status: 400 });
  }

  // Solo se puede asignar a alguien que de verdad sea miembro de esta empresa
  // (evita que un vendedorId cualquiera quede colgado de un cliente ajeno).
  if (typeof vendedorId === "string") {
    const { data: miembro } = await supabase.from("miembros").select("user_id").eq("empresa_id", sesion.empresaId).eq("user_id", vendedorId).maybeSingle();
    if (!miembro) return NextResponse.json({ error: "Esa persona no es miembro de esta empresa" }, { status: 400 });
  }

  const fila: Record<string, unknown> = { empresa_id: sesion.empresaId, cliente_clave: decodeURIComponent(clave), cliente_nombre: nombre.trim(), etapa, updated_at: new Date().toISOString() };
  if (vendedorId !== undefined) fila.vendedor_id = vendedorId; // undefined = no tocar la asignación actual

  const { error } = await supabase.from("etapas_cliente").upsert(fila, { onConflict: "empresa_id,cliente_clave" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
