import { NextResponse } from "next/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { ipDePeticion, limitePorIp } from "@/lib/limiteIp";
import { esRolProducto } from "@/lib/roles";
import type { Columna } from "@/lib/excel-parser";

// Público, sin sesión: el id del registro (uuid real, generado por
// gen_random_uuid()) es el secreto del link -- mismo criterio que las URLs
// firmadas de adjuntos, no hace falta un toggle "seguimiento_publico" aparte.
// Solo lectura, y solo expone lo mínimo (estado/fecha/servicio), nunca el
// resto de columnas del registro (teléfono, dirección, etc.).
export async function GET(req: Request, { params }: { params: Promise<{ datasetId: string; recordId: string }> }) {
  if (!limitePorIp(ipDePeticion(req), 30)) {
    return NextResponse.json({ error: "Demasiadas peticiones" }, { status: 429 });
  }
  const { datasetId, recordId } = await params;
  const admin = crearClienteAdmin();

  const { data: dataset } = await admin.from("datasets").select("columnas, empresa_id").eq("id", datasetId).single();
  if (!dataset) return NextResponse.json({ error: "No encontrado" }, { status: 404 });

  const columnas = dataset.columnas as Columna[];
  const cEstado = columnas.find((c) => c.rol === "estado");
  if (!cEstado) return NextResponse.json({ error: "No encontrado" }, { status: 404 });

  const { data: record } = await admin.from("records").select("data").eq("id", recordId).eq("dataset_id", datasetId).single();
  if (!record) return NextResponse.json({ error: "No encontrado" }, { status: 404 });

  const { data: empresa } = await admin.from("empresas").select("nombre").eq("id", dataset.empresa_id).single();
  const cFecha = columnas.find((c) => c.rol === "fecha" && c.tipo === "fecha");
  // Columna "hora" (texto, mismo criterio que esAgenda en lib/agenda.ts): cuando
  // existe, la Fecha de este módulo es SOLO fecha (sin hora real, ver
  // DynamicForm.tsx que la normaliza a medianoche UTC) y la hora de verdad vive
  // acá aparte -- se devuelve como campo propio para que la página la muestre
  // literal, en vez de combinarla con Fecha en un datetime inventado.
  const cHora = columnas.find((c) => c.key === "hora" && c.tipo === "texto");
  const cServicio = columnas.find((c) => esRolProducto(c.rol));
  const data = record.data as Record<string, unknown>;

  return NextResponse.json({
    empresaNombre: empresa?.nombre ?? "tu negocio",
    estado: String(data[cEstado.key] ?? ""),
    fecha: cFecha ? (data[cFecha.key] ?? null) : null,
    horaSeparada: !!cHora,
    hora: cHora ? (data[cHora.key] ?? null) : null,
    servicio: cServicio ? (data[cServicio.key] ?? null) : null,
  });
}
