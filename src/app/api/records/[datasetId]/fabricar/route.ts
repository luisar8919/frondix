import { NextRequest, NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { rolRestringido, rolEnEmpresa } from "@/lib/permisos";
import { fabricarProducto } from "@/lib/stock";
import type { Columna } from "@/lib/excel-parser";

// Botón "Fabricación" de un Menú/receta (ver fabricarProducto en lib/stock.ts):
// descuenta insumos y suma stock de producto terminado en un solo paso.
export async function POST(req: NextRequest, { params }: { params: Promise<{ datasetId: string }> }) {
  const { datasetId } = await params;
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });
  if (rolRestringido(rolEnEmpresa(sesion.empresas, sesion.empresaId))) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }
  const { data: { user } } = await supabase.auth.getUser();

  const { producto, cantidad } = await req.json().catch(() => ({}));
  const cantidadNum = Number(cantidad);
  if (typeof producto !== "string" || !producto.trim() || !(cantidadNum > 0)) {
    return NextResponse.json({ error: "Falta el producto o la cantidad" }, { status: 400 });
  }

  const { data: ds, error } = await supabase.from("datasets").select("columnas").eq("id", datasetId).eq("empresa_id", sesion.empresaId).single();
  if (error || !ds) return NextResponse.json({ error: "Módulo no encontrado" }, { status: 404 });

  const resultado = await fabricarProducto(supabase, sesion.empresaId, datasetId, ds.columnas as Columna[], producto.trim(), cantidadNum, user?.id ?? null);
  if ("error" in resultado) return NextResponse.json({ error: resultado.error }, { status: 422 });
  return NextResponse.json({ ok: true });
}
