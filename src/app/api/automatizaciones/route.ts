import { NextResponse } from "next/server";
import { crearClienteServidor } from "@/lib/supabase/server";
import { empresaDelUsuarioServidor } from "@/lib/sesionServidor";
import { rolRestringido, rolEnEmpresa } from "@/lib/permisos";
import { PLANTILLAS_AUTOMATIZACION } from "@/lib/recetas";
import { infoAjustarStock } from "@/lib/stock";
import type { Columna } from "@/lib/excel-parser";
import type { Regla } from "@/lib/reglas";

// Version GET de /dashboard/recetas (RecetasModulo.tsx) para la app nativa:
// en vez de portar las funciones de PLANTILLAS_AUTOMATIZACION (aplicaA,
// coincideCon, extraerValor...) a Kotlin, se resuelven ACA (mismo archivo
// recetas.ts que ya usa la web, sin duplicar logica) y se devuelve una lista
// de tarjetas ya armada, lista para pintar.
export async function GET() {
  const supabase = await crearClienteServidor();
  const sesion = await empresaDelUsuarioServidor(supabase);
  if (!sesion.ok) return NextResponse.json({ error: sesion.error }, { status: 401 });
  if (rolRestringido(rolEnEmpresa(sesion.empresas, sesion.empresaId))) {
    return NextResponse.json({ error: "Tu rol no tiene acceso a esto" }, { status: 403 });
  }

  const { data: datasets, error } = await supabase
    .from("datasets")
    .select("id, nombre, columnas, reglas")
    .eq("empresa_id", sesion.empresaId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const todos = (datasets ?? []).map((d) => ({ id: d.id as string, nombre: d.nombre as string, columnas: d.columnas as Columna[] }));

  const modulos = (datasets ?? []).map((d) => {
    const columnas = d.columnas as Columna[];
    const reglas = (d.reglas as Regla[]) ?? [];
    const nombre = d.nombre as string;
    // Ver comentario de infoAjustarStock (stock.ts): "ajustar_stock" es la
    // única plantilla cuyo aplicaA no puede verificar a qué apunta el enlace
    // (ese chequeo necesita ver OTROS datasets de la empresa) -- acá sí los
    // tenemos, así que se calcula una sola vez por módulo y pisa el `aplica`
    // genérico solo para esa tarjeta puntual.
    const ajustarStockInfo = infoAjustarStock(columnas, nombre, todos);

    function tarjeta(rc: (typeof PLANTILLAS_AUTOMATIZACION)[number]) {
      const aplica = rc.clave === "ajustar_stock" ? !!ajustarStockInfo : rc.aplicaA(columnas, nombre);
      const existente = aplica ? reglas.find((r) => rc.coincideCon(r, columnas)) : undefined;
      const activa = !!existente?.activa;
      const valorActual = existente ? rc.extraerValor(existente) : rc.valorPorDefecto;
      const opciones = rc.opcionesValor?.(columnas) ?? null;
      const campoFaltante = !aplica ? rc.columnaFaltante?.(columnas, nombre) ?? null : null;
      return {
        clave: rc.clave,
        icono: rc.icono,
        titulo: rc.titulo,
        descripcion: rc.descripcion(valorActual || rc.valorPorDefecto),
        tipoValor: rc.tipoValor,
        valorActual,
        opciones,
        aplica,
        activa,
        requisito: rc.requisito,
        especifica: rc.especifica,
        campoFaltanteLabel: campoFaltante?.columna.label ?? null,
      };
    }

    return {
      datasetId: d.id as string,
      nombre,
      especificas: PLANTILLAS_AUTOMATIZACION.filter((rc) => rc.especifica && rc.aplicaA(columnas, nombre)).map(tarjeta),
      generales: PLANTILLAS_AUTOMATIZACION.filter((rc) => !rc.especifica).map(tarjeta),
    };
  });

  return NextResponse.json({ modulos });
}
