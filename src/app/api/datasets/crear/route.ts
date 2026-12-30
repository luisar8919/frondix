import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { crearClienteServidor } from "@/lib/supabase/server";
import { limiteModulos } from "@/lib/limites";
import { tieneSuscripcionActiva } from "@/lib/suscripcion";
import { plantillaVentas, plantillaCompras, PLANTILLAS_EXTRA } from "@/lib/plantillasModulo";
import { tipoModulo, esRolProducto } from "@/lib/roles";
import { esStock, esMenu, esServicios } from "@/lib/stock";
import type { Regla } from "@/lib/reglas";
import { plantillaPorClave } from "@/lib/recetas";
import type { Columna } from "@/lib/excel-parser";

const CLAVES_PLANTILLA_EXTRA = new Set(PLANTILLAS_EXTRA.map((p) => p.clave));

// La carga de Excel enlaza Producto->Stock sola (crearModuloStockSiPedido en
// upload/auto/route.ts); crear módulos vacíos acá (modo lote del selector por
// rubro, "+ Registrar venta/compra", un módulo Stock agregado después) no lo
// hacía -- las compras/ventas nunca ajustaban el Stock aunque las 3 tablas
// existieran, porque ajustarStockDesdeRegistro necesita ese enlace para
// encontrar el Stock (ver datasetStockDe en lib/stock.ts). Mejor esfuerzo:
// mira TODOS los módulos de la empresa (no solo los recién creados, para
// cubrir también agregar un Stock cuando Ventas/Compras ya existían) y
// enlaza cualquier columna Producto sin enlace de un módulo Ventas/Compras
// al primer módulo que "parezca" Stock -- o, si ese módulo trae columna
// "estado" (patrón de servicios, ej. Órdenes de servicio/Delivery/Reservas),
// a un catálogo de Servicios con insumos/Menú si existe uno en el lote, o si
// no, a un catálogo simple de Servicios (Producto + Precio, ver esServicios
// en stock.ts) creado bajo demanda -- así un módulo de servicios (ej.
// Membresías) siempre tiene de dónde sacar precio/catálogo para el Punto de
// Venta, sin depender de que exista un Stock o Menú real en la empresa.
// stockElegidoId/soloParaIds: elección explícita del usuario al crear Ventas
// ("¿a qué Stock asocias el Punto de Venta?", ver NuevoModuloForm/
// CategoriaMovimientos) -- sin esto, se sigue comportando como siempre
// (el primer Stock que encuentre). soloParaIds acota la elección a los
// módulos recién insertados en ESTA llamada, para no re-enlazar de golpe
// algún otro módulo de Ventas/Compras viejo y sin enlazar que ya hubiera en
// la empresa de antes.
async function enlazarStockAutomatico(
  supabase: SupabaseClient,
  empresaId: string,
  stockElegidoId?: string,
  soloParaIds?: string[]
) {
  try {
    const { data: todos } = await supabase.from("datasets").select("id, nombre, columnas, reglas").eq("empresa_id", empresaId);
    if (!todos) return;
    const stock = todos.find((d) => esStock(d.columnas as Columna[]));
    const cProductoStock = stock ? (stock.columnas as Columna[]).find((c) => c.rol === "producto") : undefined;
    const stockElegido = stockElegidoId ? todos.find((d) => d.id === stockElegidoId && esStock(d.columnas as Columna[])) : undefined;
    const cProductoStockElegido = stockElegido ? (stockElegido.columnas as Columna[]).find((c) => c.rol === "producto") : undefined;
    // Servicios con insumos / Menú (ver esMenu en stock.ts): catálogo de
    // servicios con receta propia (ej. "Cambio de aceite" consume repuestos).
    // Un Producto de SERVICIOS (columna "estado" presente, ej. Órdenes de
    // servicio/Delivery/Reservas creadas en el mismo lote del onboarding)
    // debe enlazar ACÁ, no a un Stock real -- el nombre de un servicio no es
    // el de un insumo físico. Mismo criterio que esServicios en
    // PuntoDeVenta.tsx.
    const menu = todos.find((d) => esMenu(d.columnas as Columna[]));
    const cProductoMenu = menu ? (menu.columnas as Columna[]).find((c) => c.rol === "producto") : undefined;
    // Catálogo simple de Servicios ya existente (si otra corrida anterior ya
    // lo creó) -- se reusa en vez de crear uno nuevo cada vez. Tipado solo con
    // los 2 campos que de verdad se usan (id/columnas), para que asignarle el
    // dataset recién creado en crearCatalogoServicios() no choque de tipos.
    let servicios: { id: string; columnas: Columna[] } | undefined = todos.find((d) => esServicios(d.columnas as Columna[]));
    let cProductoServicios = servicios ? servicios.columnas.find((c) => c.rol === "producto") : undefined;

    // Se crea perezosamente, la PRIMERA vez que de verdad hace falta (dentro
    // del loop de abajo) -- nunca si la empresa es puro retail sin ningún
    // módulo de servicios sin enlazar.
    async function crearCatalogoServicios() {
      const columnasNuevas: Columna[] = [
        { key: "producto", label: "Servicio", tipo: "texto", rol: "producto", sospechosa: false },
        { key: "precio", label: "Precio", tipo: "numero", rol: "precio", sospechosa: false },
      ];
      const { data: creado } = await supabase
        .from("datasets")
        .insert({ empresa_id: empresaId, nombre: "Servicios", columnas: columnasNuevas, plantilla: null })
        .select("id, columnas")
        .single();
      if (creado) {
        servicios = creado as { id: string; columnas: Columna[] };
        cProductoServicios = (creado.columnas as Columna[]).find((c) => c.rol === "producto");
      }
    }

    for (const d of todos) {
      if (d.id === stock?.id || d.id === menu?.id || d.id === servicios?.id) continue;
      const columnas = d.columnas as Columna[];
      const tipo = tipoModulo(columnas.map((c) => c.rol), d.nombre);
      if (tipo !== "ventas" && tipo !== "compras") continue;
      const idx = columnas.findIndex((c) => esRolProducto(c.rol));
      if (idx === -1 || columnas[idx].enlace) continue;

      // "estado" (Pendiente/Activa/En curso...) marca un flujo de trabajo, no
      // necesariamente un servicio con receta -- pero sí basta para saber que
      // "producto" acá es una ETIQUETA (plan de membresía, curso, proyecto,
      // servicio) y NO el nombre literal de un ítem físico de Stock. Si existe
      // un Menú con receta, se enlaza ahí (puede consumir insumos, como el
      // taller); si no, se enlaza al catálogo simple de Servicios (creándolo
      // si todavía no existe) -- jamás cae a Stock como si "Plan Mensual"
      // fuera un producto físico (bug real: una Membresía terminaba
      // mostrando proteína/toallas de Stock como si fueran planes).
      // Compras es la única excepción real: comprarle a un proveedor SIEMPRE
      // es reponer Stock, tenga o no esta columna "estado" propia.
      const esServicio = columnas.some((c) => c.rol === "estado");
      if (esServicio && tipo !== "compras" && (!menu || !cProductoMenu) && (!servicios || !cProductoServicios)) {
        await crearCatalogoServicios();
      }
      // Para el módulo que el usuario acaba de crear eligiendo un Stock a
      // mano, ese Stock gana sobre "el primer Stock que haya" -- cualquier
      // otro módulo de este mismo loop sigue con el automático de siempre.
      const stockParaEsteModulo =
        soloParaIds?.includes(d.id) && stockElegido && cProductoStockElegido
          ? { datasetId: stockElegido.id, columnaKey: cProductoStockElegido.key }
          : stock && cProductoStock
            ? { datasetId: stock.id, columnaKey: cProductoStock.key }
            : undefined;
      const destino =
        esServicio && tipo !== "compras"
          ? menu && cProductoMenu
            ? { datasetId: menu.id, columnaKey: cProductoMenu.key }
            : servicios && cProductoServicios
              ? { datasetId: servicios.id, columnaKey: cProductoServicios.key }
              : undefined
          : stockParaEsteModulo;
      if (!destino) continue;

      const nuevasColumnas = columnas.map((c, i) => (i === idx ? { ...c, enlace: destino } : c));
      // La regla es un espejo 1:1 del enlace que se acaba de crear: así el
      // ajuste de Stock deja de ser magia invisible y el usuario la puede ver
      // (y apagar sin romper el enlace) desde "Editar tabla y campos". El
      // catálogo simple de Servicios no tiene "cantidad" ni "composicion" --
      // la regla ahí sería un no-op invisible (confirmado leyendo
      // ajustarStockDesdeRegistro: ni datasetStockDe ni datasetMenuDe la
      // reconocen), así que no se ofrece por no confundir con una
      // automatización que en realidad nunca hace nada.
      const reglasActuales = (d.reglas as Regla[]) ?? [];
      const yaTiene = reglasActuales.some((r) => r.accion.tipo === "ajustar_stock");
      const construida = destino.datasetId === servicios?.id ? null : plantillaPorClave("ajustar_stock").construir(nuevasColumnas, "");
      const nuevasReglas = yaTiene || !construida
        ? reglasActuales
        : [...reglasActuales, { ...construida, id: crypto.randomUUID() } satisfies Regla];
      await supabase.from("datasets").update({ columnas: nuevasColumnas, reglas: nuevasReglas }).eq("id", d.id);
    }
  } catch {
    // mejor esfuerzo: si falla, los módulos ya se crearon bien, no vale la
    // pena devolver un error genérico por esta limpieza secundaria.
  }
}

// Crea uno o varios módulos vacíos sin pasar por subir un Excel -- mismo tope
// de módulos que /api/upload/auto, y la inserción pasa por el cliente de
// sesión (RLS ya exige ser miembro de la empresa, igual que el resto de la
// app). Dos formas de llamarlo:
// - { empresaId, tipo: "compras"|"ventas", nombre? } -- una plantilla fija
//   (botón "+ Registrar compra/venta"). Nunca lleva "plantilla": queda
//   gratis para siempre.
// - { empresaId, modulos: [{ nombre, columnas, plantilla? }] } -- columnas ya
//   armadas, usado tanto por el asistente de IA para negocios sin Excel (sin
//   "plantilla", gratis) como por /dashboard/modulos/nuevo (con "plantilla":
//   la clave del catálogo curado, ver PLANTILLAS_EXTRA -- eso es lo que
//   bloquearDataset usa para saber si el módulo es "adicional").
export async function POST(req: NextRequest) {
  const supabase = await crearClienteServidor();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { empresaId, tipo, nombre, modulos, stockDatasetId } = await req.json();
  if (typeof empresaId !== "string") {
    return NextResponse.json({ error: "Falta empresaId" }, { status: 400 });
  }

  const aCrear: { nombre: string; columnas: Columna[]; plantilla: string | null; reglas: Regla[]; usaMesas: boolean }[] = Array.isArray(modulos)
    ? modulos
        .filter((m) => m && typeof m.nombre === "string" && m.nombre.trim() && Array.isArray(m.columnas) && m.columnas.length > 0)
        .map((m) => ({
          nombre: String(m.nombre).trim().slice(0, 120),
          columnas: m.columnas as Columna[],
          plantilla: typeof m.plantilla === "string" && CLAVES_PLANTILLA_EXTRA.has(m.plantilla) ? m.plantilla : null,
          // Reglas sugeridas por la plantilla elegida (ver reglasSugeridas en
          // plantillasModulo.ts) -- el cliente ya las resolvió y las manda armadas,
          // acá solo se les asigna un id propio (nunca se confía en uno mandado
          // desde afuera) antes de guardarlas, mismo criterio que las columnas.
          reglas: Array.isArray(m.reglas) ? (m.reglas as Regla[]).map((r) => ({ ...r, id: crypto.randomUUID() })) : [],
          // "¿Atiendes mesas/sillas/turnos en paralelo?" del onboarding (ver
          // PREGUNTAS_POR_CATEGORIA en plantillasModulo.ts) -- solo tiene
          // sentido para el módulo de Ventas que se está creando.
          usaMesas: !!m.usaMesas,
        }))
    : ["compras", "ventas"].includes(tipo)
      ? [{
          nombre: (typeof nombre === "string" && nombre.trim()) || (tipo === "compras" ? "Compras" : "Ventas"),
          columnas: tipo === "compras" ? plantillaCompras() : plantillaVentas(),
          plantilla: null,
          reglas: [],
          usaMesas: false,
        }]
      : [];

  if (aCrear.length === 0) {
    return NextResponse.json({ error: "Faltan datos: tipo (compras|ventas) o modulos" }, { status: 400 });
  }

  // Los módulos del catálogo curado (PLANTILLAS_EXTRA) son "adicionales": solo
  // se pueden crear con la prueba gratis activa o el plan pago. Ventas/Compras
  // y cualquier módulo sin "plantilla" (Excel, sugerencia por IA) son gratis
  // siempre, no pasan por acá.
  if (aCrear.some((m) => m.plantilla !== null) && !(await tieneSuscripcionActiva(supabase, empresaId))) {
    return NextResponse.json(
      { error: "Este módulo es parte de la prueba gratis o el plan pago. Actívalo para crearlo.", requierePlan: true },
      { status: 402 }
    );
  }

  const { actuales, limite } = await limiteModulos(supabase, empresaId);
  if (actuales + aCrear.length > limite) {
    return NextResponse.json(
      { error: `Tu plan permite hasta ${limite} módulos y ya tienes ${actuales}. Borra alguno que no uses, o activa el plan pago para hasta 30.` },
      { status: 422 }
    );
  }

  let { data: datasets, error } = await supabase
    .from("datasets")
    .insert(aCrear.map((m) => ({ empresa_id: empresaId, nombre: m.nombre, columnas: m.columnas, plantilla: m.plantilla, reglas: m.reglas, usa_mesas: m.usaMesas })))
    .select();
  // "usa_mesas" (migración 48) todavía no corrida: se reintenta sin esa
  // columna en vez de impedir crear CUALQUIER módulo nuevo por esto -- la
  // pregunta de mesas del onboarding simplemente no persiste hasta que se
  // corra la migración.
  if (error && (error.code === "42703" || error.code === "PGRST204")) {
    ({ data: datasets, error } = await supabase
      .from("datasets")
      .insert(aCrear.map((m) => ({ empresa_id: empresaId, nombre: m.nombre, columnas: m.columnas, plantilla: m.plantilla, reglas: m.reglas })))
      .select());
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Si este mismo request creó un Stock nuevo (ej. "Crear un Stock nuevo" del
  // selector), ese gana por defecto sobre cualquier Stock viejo que ya
  // existiera en la empresa -- sin esto, el Ventas recién creado se enlazaría
  // al primer Stock que "encuentre" (el viejo), no al que la persona recién
  // pidió crear junto con él.
  const stockRecienCreado = typeof stockDatasetId !== "string" ? (datasets ?? []).find((d) => esStock(d.columnas as Columna[])) : undefined;
  await enlazarStockAutomatico(
    supabase,
    empresaId,
    typeof stockDatasetId === "string" ? stockDatasetId : stockRecienCreado?.id,
    (datasets ?? []).map((d) => d.id as string)
  );

  return NextResponse.json({ dataset: datasets?.[0], datasets });
}
