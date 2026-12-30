"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { crearClienteBrowser } from "@/lib/supabase/client";
import { empresaDelUsuario } from "@/lib/sesion";
import { tieneSuscripcionActiva } from "@/lib/suscripcion";
import { tipoModulo } from "@/lib/roles";
import { esStock } from "@/lib/stock";
import {
  CATEGORIAS_MODULOS, PLANTILLAS_EXTRA, PREGUNTAS_POR_CATEGORIA, TIPOS_NEGOCIO_POR_CATEGORIA, CLAVES_ADMITEN_CREDITO,
  COLUMNA_SALDO_PENDIENTE, PREGUNTA_FIADO_VENTAS, PREGUNTA_FIADO_COMPRAS,
  COLUMNA_METODO_PAGO, PREGUNTA_METODO_PAGO, COLUMNA_FECHA_VENCIMIENTO_STOCK, PREGUNTA_FECHA_VENCIMIENTO_STOCK,
  COLUMNAS_DELIVERY_VENTAS, PREGUNTA_DELIVERY_VENTAS, PREGUNTA_USA_MESAS_VENTAS, reglaExcluirCancelado,
  descripcionReglaSugerida, plantillaVentas, plantillaCompras, plantillaStock,
} from "@/lib/plantillasModulo";
import type { Columna } from "@/lib/excel-parser";
import type { Regla } from "@/lib/reglas";

// Rubros donde Stock tiene sentido como recomendación de entrada -- el resto
// (servicios, finanzas, consignación, cobro recurrente, proyectos) no vende
// unidades físicas que llevar en inventario.
const CATEGORIAS_CON_STOCK = new Set(["stock_local", "produccion"]);

// "servicios" por sí sola no necesita Stock (un consultorio o una reserva no
// consumen insumos), pero SÍ cuando esa categoría trae de fábrica un
// catálogo de servicios con receta (Servicios con insumos/Menú, ej. un
// taller mecánico o una peluquería) -- sin un Stock real de respaldo, la
// receta de insumos nunca tiene de dónde descontar (ver
// dispatchDescontarInsumosMenu en lib/stock.ts, que busca "el primer Stock
// real de la empresa" sin que nadie lo enlace a mano).
function categoriaOfreceStock(clave: string): boolean {
  return CATEGORIAS_CON_STOCK.has(clave) || PLANTILLAS_EXTRA.some((p) => p.categoria === clave && (p.clave === "servicios_insumos" || p.clave === "menu"));
}

// Claves de seleccionLote que son preguntas genéricas (agregan una columna a
// Ventas/Stock), no un módulo propio -- se excluyen del conteo "Crear N
// módulo(s)" del checklist.
const CLAVES_LOTE_NO_SON_MODULO = new Set(["fiado_ventas", "fiado_compras", "metodo_pago", "fecha_vencimiento_stock", "delivery_ventas", "usa_mesas_ventas"]);

// Catálogo de módulos listos para usar más allá de Ventas/Compras (ver
// PLANTILLAS_EXTRA en lib/plantillasModulo.ts). Primero se elige el tipo de
// negocio (CATEGORIAS_MODULOS) para no tener que leer las 17 descripciones de
// una -- mismo patrón que ya usa el menú de Módulos (Ventas/Compras/Stock/
// Proveedor/Cliente). Un click elige la plantilla, confirma el nombre y crea
// el módulo ya con sus campos, mismo endpoint que ya usa "Empezar sin Excel"
// (/api/datasets/crear). Si llega con ?categoria=<clave> (desde el onboarding
// en /auth/completar, que ya preguntó el rubro) arranca directo en esa
// categoría, sin repetir la pregunta.
export default function NuevoModuloPage() {
  return (
    <Suspense fallback={null}>
      <NuevoModuloForm />
    </Suspense>
  );
}

function NuevoModuloForm() {
  const router = useRouter();
  const categoriaInicial = useSearchParams().get("categoria");
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [categoria, setCategoria] = useState<(typeof CATEGORIAS_MODULOS)[number] | null>(
    () => CATEGORIAS_MODULOS.find((c) => c.clave === categoriaInicial) ?? null
  );
  const [elegida, setElegida] = useState<(typeof PLANTILLAS_EXTRA)[number] | null>(null);
  const [nombre, setNombre] = useState("");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planActivo, setPlanActivo] = useState<boolean | null>(null);
  const [activandoPrueba, setActivandoPrueba] = useState(false);

  // Modo lote: solo al llegar recién del onboarding (?categoria= en la URL) --
  // navegar acá después a mano (desde "+ Agregar módulo") sigue siendo elegir
  // de a uno, para no forzar el lote en alguien que ya tiene su negocio armado.
  const [modoLote, setModoLote] = useState(!!categoriaInicial);
  const [existentes, setExistentes] = useState<{ ventas: boolean; compras: boolean; stock: boolean } | null>(null);
  const [seleccionLote, setSeleccionLote] = useState<Record<string, boolean>>({});
  const [seleccionReglas, setSeleccionReglas] = useState<Record<string, boolean>>({});
  // Igual que seleccionReglas pero para "esto se cobra a crédito" por módulo
  // (ver CLAVES_ADMITEN_CREDITO) -- agrega Saldo pendiente a ESE módulo, no al
  // fiado genérico de Ventas/Compras de abajo.
  const [seleccionCredito, setSeleccionCredito] = useState<Record<string, boolean>>({});
  const [creandoLote, setCreandoLote] = useState(false);
  // Paso previo al checklist, solo si hay algo que preguntar: la categoría
  // tiene preguntas propias (ver PREGUNTAS_POR_CATEGORIA) o se va a crear
  // Ventas/Compras de cero (fiado/crédito, ver más abajo) -- si no hay ninguna
  // de las dos, pasa directo al checklist igual que antes.
  const [preguntasRespondidas, setPreguntasRespondidas] = useState(false);
  // Atajo opcional sobre el checklist de abajo: qué tipo de negocio concreto
  // eligió dentro del rubro actual (ver TIPOS_NEGOCIO_POR_CATEGORIA) -- solo
  // para saber cuál mostrar marcado en el selector, el estado real que
  // importa sigue siendo seleccionLote.
  const [tipoNegocioElegido, setTipoNegocioElegido] = useState<string | null>(null);
  // Paso propio ANTES de "Cuéntanos un poco más", solo si el rubro elegido
  // tiene tipos de negocio definidos (ver TIPOS_NEGOCIO_POR_CATEGORIA) -- una
  // pantalla aparte con un único "Continuar" propio, no una fila más dentro
  // del checklist.
  const [tipoNegocioRespondido, setTipoNegocioRespondido] = useState(false);
  // Paso final, solo en modo lote (llegando del onboarding): la estructura ya
  // quedó creada, ahora se pregunta por el Excel -- nunca antes, para que la
  // primera pregunta real sea sobre el negocio, no sobre un archivo.
  const [pasoDatos, setPasoDatos] = useState(false);
  const [datasetIdsCreados, setDatasetIdsCreados] = useState<string[]>([]);
  const [generandoMuestra, setGenerandoMuestra] = useState(false);
  // Paso propio ENTRE crear los módulos y pasoDatos, solo si este lote creó
  // Ventas: a qué Stock asociar el Punto de Venta para descontar al vender.
  // Se pregunta DESPUÉS de crear (no antes, como un principio) para que la
  // lista de Stocks ya refleje la realidad -- incluido un Stock que este
  // mismo lote acabe de crear junto con Ventas.
  const [pasoStock, setPasoStock] = useState(false);
  const [datasetVentasId, setDatasetVentasId] = useState<string | null>(null);
  const [stocksParaElegir, setStocksParaElegir] = useState<{ id: string; nombre: string }[]>([]);
  const [stockElegido, setStockElegido] = useState("");
  const [aplicandoStock, setAplicandoStock] = useState(false);

  // Solo al montar: quién es la empresa y si tiene plan activo -- no depende
  // de qué rubro esté elegido, así que no hace falta repetirlo si el usuario
  // vuelve atrás y elige otro.
  useEffect(() => {
    const supabase = crearClienteBrowser();
    (async () => {
      const r = await empresaDelUsuario(supabase);
      if (!r.ok) return;
      setEmpresaId(r.empresaId);
      setPlanActivo(await tieneSuscripcionActiva(supabase, r.empresaId));
    })();
  }, []);

  // Recalcula existentes/seleccionLote/preguntasRespondidas para el rubro
  // ACTUAL -- separado del efecto de arriba (que antes solo miraba
  // categoriaInicial, el de la URL) para que volver atrás y elegir OTRO rubro
  // (botón "Atrás" de abajo) recalcule todo de nuevo en vez de quedarse con
  // la selección del rubro anterior.
  useEffect(() => {
    if (!modoLote || !categoria || !empresaId) return;
    const supabase = crearClienteBrowser();
    (async () => {
      // Para no duplicar Ventas/Compras/Stock si el Excel (o una sesión
      // anterior) ya los creó -- el lote recomendado solo ofrece lo que falta.
      const { data: datasetsCrudos } = await supabase.from("datasets").select("id, nombre, columnas").eq("empresa_id", empresaId);
      const datasets = (datasetsCrudos ?? []).map((d) => ({ id: d.id as string, nombre: d.nombre, columnas: d.columnas as Columna[] }));
      const tipos = datasets.map((d) => tipoModulo(d.columnas.map((c) => c.rol), d.nombre));
      const ex = {
        ventas: tipos.includes("ventas"),
        compras: tipos.includes("compras"),
        stock: datasets.some((d) => esStock(d.columnas)),
      };
      setExistentes(ex);
      const inicial: Record<string, boolean> = {
        ventas: !ex.ventas && categoria.ventasPorDefecto,
        compras: !ex.compras && categoria.comprasPorDefecto,
        stock: !ex.stock && categoriaOfreceStock(categoria.clave),
      };
      const reglasIniciales: Record<string, boolean> = {};
      for (const p of PLANTILLAS_EXTRA.filter((p) => p.categoria === categoria.clave)) {
        inicial[p.clave] = true;
        if (p.reglasSugeridas) reglasIniciales[p.clave] = true;
      }
      setSeleccionLote(inicial);
      setSeleccionReglas(reglasIniciales);
      setTipoNegocioElegido(null);
      setTipoNegocioRespondido(false);
      // Preguntas genéricas (no por categoría): fiado/crédito y método de pago
      // si se va a crear Ventas/Compras, fecha de vencimiento si se va a crear
      // Stock. Ninguna se marca por defecto -- son rasgos del negocio, no algo
      // típico de la categoría (a diferencia del resto del lote).
      const hayPreguntasGenericas = !ex.ventas || !ex.compras || (!ex.stock && categoriaOfreceStock(categoria.clave));
      setPreguntasRespondidas(!PREGUNTAS_POR_CATEGORIA[categoria.clave]?.length && !hayPreguntasGenericas);
    })();
  }, [modoLote, categoria, empresaId]);

  // "Atrás" desde "Cuéntanos un poco más": vuelve a elegir rubro -- limpia
  // todo lo que dependía del rubro anterior para que el efecto de arriba
  // recalcule de cero apenas se elija uno nuevo (si no, quedaría la
  // selección vieja mezclada con la del rubro nuevo).
  function volverARubro() {
    setCategoria(null);
    setExistentes(null);
    setPreguntasRespondidas(false);
    setSeleccionLote({});
    setSeleccionReglas({});
    setSeleccionCredito({});
    setTipoNegocioElegido(null);
    setTipoNegocioRespondido(false);
  }

  // "Atrás" desde "Cuéntanos un poco más" cuando el rubro SÍ tenía paso de
  // tipo de negocio: vuelve a esa pantalla (no directo al rubro) para poder
  // cambiar de tipo sin perder la elección de rubro.
  function volverATipoNegocio() {
    setTipoNegocioRespondido(false);
  }

  // Elegir un tipo de negocio concreto (ver TIPOS_NEGOCIO_POR_CATEGORIA) marca
  // SOLO las preguntas de este rubro que son típicas de ese negocio -- el
  // resto de las preguntas de este mismo rubro se destildan (para poder
  // cambiar de tipo sin arrastrar marcas del anterior), pero nunca toca las
  // preguntas genéricas (fiado/método de pago/delivery/mesas) ni ventas/
  // compras/stock, que son rasgos del negocio, no del tipo específico.
  function elegirTipoNegocio(tipo: { clave: string; marca: string[] }) {
    if (!categoria) return;
    setTipoNegocioElegido(tipo.clave);
    const clavesDelRubro = (PREGUNTAS_POR_CATEGORIA[categoria.clave] ?? []).map((q) => q.clave);
    setSeleccionLote((s) => {
      const siguiente = { ...s };
      for (const clave of clavesDelRubro) siguiente[clave] = tipo.marca.includes(clave);
      return siguiente;
    });
  }

  // Incluye también las plantillas de OTRA categoría que esta categoría
  // pregunta explícitamente (ej. Delivery para stock_local, Mermas para
  // producción, ver PREGUNTAS_POR_CATEGORIA) -- sin esto, marcar "sí" en esa
  // pregunta no tendría dónde mostrar la fila del checklist ni se crearía.
  const clavesPreguntadas = categoria ? (PREGUNTAS_POR_CATEGORIA[categoria.clave] ?? []).map((q) => q.clave) : [];
  const plantillasDeLaCategoria = categoria ? PLANTILLAS_EXTRA.filter((p) => p.categoria === categoria.clave || clavesPreguntadas.includes(p.clave)) : [];
  // "Delivery" se excluye SOLO del checklist del onboarding (lote) -- ahí ya
  // se ofrece como pregunta genérica que agrega columnas a Ventas (ver
  // PREGUNTA_DELIVERY_VENTAS más abajo), para no duplicar la misma idea como
  // módulo aparte. Eligiéndolo a mano (uno por uno) sigue intacto.
  const plantillasLoteChecklist = plantillasDeLaCategoria.filter((p) => p.clave !== "delivery");

  // Las preguntas que dependen de otra (ej. Hitos de proyecto de Obras) solo
  // cuentan si la de la que dependen quedó marcada -- si no, se descartan acá
  // aunque hayan arrancado en true, para no crear algo que nunca se mostró.
  function continuarPreguntas() {
    if (!categoria) return;
    const preguntas = PREGUNTAS_POR_CATEGORIA[categoria.clave] ?? [];
    setSeleccionLote((s) => {
      const siguiente = { ...s };
      for (const p of preguntas) if (p.dependeDe && !s[p.dependeDe]) siguiente[p.clave] = false;
      return siguiente;
    });
    setPreguntasRespondidas(true);
  }

  async function crearLote() {
    if (!empresaId || !categoria) return;
    const curadasSeleccionadas = plantillasLoteChecklist.filter((p) => seleccionLote[p.clave]);
    if (curadasSeleccionadas.length > 0 && planActivo === false) return activarPrueba();

    setCreandoLote(true);
    setError(null);
    const modulos: { nombre: string; columnas: Columna[]; plantilla: string | null; reglas?: Omit<Regla, "id">[]; usaMesas?: boolean }[] = [];
    if (seleccionLote.ventas) {
      const columnasVentas = [
        ...plantillaVentas(),
        ...(seleccionLote.fiado_ventas ? [COLUMNA_SALDO_PENDIENTE] : []),
        ...(seleccionLote.metodo_pago ? [COLUMNA_METODO_PAGO] : []),
        ...(seleccionLote.delivery_ventas ? COLUMNAS_DELIVERY_VENTAS : []),
      ];
      // Mismo motivo que Delivery como módulo aparte: un pedido cancelado no
      // debe sumar como ingreso real en Reportes (ver reglaExcluirCancelado).
      const reglasVentas = seleccionLote.delivery_ventas ? reglaExcluirCancelado("Cancelado") : undefined;
      modulos.push({ nombre: "Ventas", columnas: columnasVentas, plantilla: null, reglas: reglasVentas, usaMesas: !!seleccionLote.usa_mesas_ventas });
    }
    if (seleccionLote.compras) modulos.push({ nombre: "Compras", columnas: seleccionLote.fiado_compras ? [...plantillaCompras(), COLUMNA_SALDO_PENDIENTE] : plantillaCompras(), plantilla: null });
    if (seleccionLote.stock) {
      const columnasStock = [...plantillaStock(), ...(seleccionLote.fecha_vencimiento_stock ? [COLUMNA_FECHA_VENCIMIENTO_STOCK] : [])];
      modulos.push({ nombre: "Stock", columnas: columnasStock, plantilla: null });
    }
    for (const p of curadasSeleccionadas) {
      const columnas = seleccionCredito[p.clave] ? [...p.columnas(), COLUMNA_SALDO_PENDIENTE] : p.columnas();
      modulos.push({ nombre: p.nombre, columnas, plantilla: p.clave, reglas: seleccionReglas[p.clave] ? p.reglasSugeridas?.() : undefined });
    }

    try {
      const res = await fetch("/api/datasets/crear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresaId, modulos }),
      });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "No se pudieron crear los módulos");
      router.refresh(); // el layout (desplegable "Módulos") quedaría desactualizado si no
      const creados = body.datasets as { id: string; nombre: string }[];
      setDatasetIdsCreados(creados.map((d) => d.id));

      const ventasCreado = creados.find((d) => d.nombre === "Ventas");
      if (ventasCreado) {
        const supabase = crearClienteBrowser();
        const { data: datasetsCrudos } = await supabase.from("datasets").select("id, nombre, columnas").eq("empresa_id", empresaId);
        const stocks = (datasetsCrudos ?? [])
          .filter((d) => esStock(d.columnas as Columna[]))
          .map((d) => ({ id: d.id as string, nombre: d.nombre as string }));
        setDatasetVentasId(ventasCreado.id);
        setStocksParaElegir(stocks);
        setStockElegido("");
        setPasoStock(true);
      } else {
        setPasoDatos(true);
      }
    } catch {
      setError("No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setCreandoLote(false);
    }
  }

  // Reusa el mismo endpoint genérico que "Enlaces" (EnlacesTabla.tsx) -- no
  // hace falta uno nuevo, solo le mandamos el enlace de la columna Producto.
  async function continuarDesdePasoStock() {
    if (datasetVentasId && stockElegido) {
      setAplicandoStock(true);
      try {
        await fetch(`/api/datasets/${datasetVentasId}/enlaces`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enlaces: { producto: { datasetId: stockElegido, columnaKey: "producto" } } }),
        });
      } catch {
        // mejor esfuerzo: si falla, el módulo ya quedó creado y enlazado al
        // automático de siempre -- siempre se puede corregir después desde
        // "Enlaces", no vale la pena bloquear el resto del flujo por esto.
      } finally {
        setAplicandoStock(false);
      }
    }
    setPasoStock(false);
    setPasoDatos(true);
  }

  function irASubirExcel() {
    // ?acoplar= -- deja que /dashboard/upload preseleccione estos módulos como
    // destino en vez de "crear nuevo" por defecto (ver destinoPorDefecto ahí).
    router.push(`/dashboard/upload?acoplar=${datasetIdsCreados.join(",")}`);
  }

  function omitirDatosDeMuestra() {
    router.push("/dashboard");
  }

  async function usarDatosDeMuestra() {
    setGenerandoMuestra(true);
    setError(null);
    try {
      const res = await fetch("/api/datasets/datos-muestra", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetIds: datasetIdsCreados }),
      });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "No se pudieron generar los datos de muestra");
      router.push("/dashboard");
    } catch {
      setError("No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setGenerandoMuestra(false);
    }
  }

  async function activarPrueba() {
    if (!empresaId) return;
    setActivandoPrueba(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/activar-prueba", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresaId }),
      });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "No se pudo activar la prueba gratis");
      setPlanActivo(true);
    } catch {
      setError("No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setActivandoPrueba(false);
    }
  }

  function elegir(p: (typeof PLANTILLAS_EXTRA)[number]) {
    setElegida(p);
    setNombre(p.nombre);
    setError(null);
  }

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (!empresaId || !elegida || !nombre.trim()) return;
    setCreando(true);
    setError(null);
    try {
      const res = await fetch("/api/datasets/crear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empresaId,
          modulos: [{ nombre: nombre.trim(), columnas: elegida.columnas(), plantilla: elegida.clave, reglas: elegida.reglasSugeridas?.() }],
        }),
      });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "No se pudo crear el módulo");
      router.refresh();
      router.push(`/dashboard/${body.dataset.id}`);
    } catch {
      setError("No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setCreando(false);
    }
  }

  return (
    <>
      <div className="panel-cabecera">
        <div>
          <h1>Agregar módulo</h1>
          <p className="suave" style={{ maxWidth: "62ch" }}>
            {!categoria
              ? "¿Qué tipo de negocio tienes? Según eso te mostramos las tablas que te podrían servir, además de Ventas y Compras."
              : "Elige una tabla lista para usar. Nace vacía, con los campos ya pensados para eso -- los puedes editar después desde “Editar módulo”."}
          </p>
        </div>
      </div>

      {!categoria && !elegida && (
        <div className="grilla-tablas">
          {CATEGORIAS_MODULOS.map((c) => (
            <button
              key={c.clave}
              type="button"
              className="tarjeta tarjeta-tabla"
              style={{ textAlign: "left", cursor: "pointer" }}
              onClick={() => setCategoria(c)}
            >
              <h3>{c.titulo}</h3>
              <p className="suave pequeno">{c.descripcion}</p>
            </button>
          ))}
        </div>
      )}

      {categoria && !elegida && modoLote && !existentes && (
        <p className="suave">Cargando...</p>
      )}

      {categoria && !elegida && modoLote && existentes && (TIPOS_NEGOCIO_POR_CATEGORIA[categoria.clave]?.length ?? 0) > 0 && !tipoNegocioRespondido && (
        <div className="tarjeta" style={{ maxWidth: 560 }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>¿Qué tipo de negocio es?</h2>
          <p className="suave pequeno">Así marcamos solas las preguntas típicas de tu negocio en el siguiente paso.</p>
          {TIPOS_NEGOCIO_POR_CATEGORIA[categoria.clave]?.map((t) => (
            <label key={t.clave} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input
                type="radio"
                name="tipo-negocio"
                checked={tipoNegocioElegido === t.clave}
                onChange={() => elegirTipoNegocio(t)}
                style={{ marginTop: 3 }}
              />
              <span>{t.etiqueta}</span>
            </label>
          ))}
          <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
            <button type="button" className="btn btn-fantasma" onClick={volverARubro}>← Atrás</button>
            <button type="button" className="btn btn-primario" onClick={() => setTipoNegocioRespondido(true)}>Continuar</button>
          </div>
        </div>
      )}

      {categoria && !elegida && modoLote && existentes && ((TIPOS_NEGOCIO_POR_CATEGORIA[categoria.clave]?.length ?? 0) === 0 || tipoNegocioRespondido) && !preguntasRespondidas && (
        <div className="tarjeta" style={{ maxWidth: 560 }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Cuéntanos un poco más</h2>
          <p className="suave pequeno">Así te armamos el catálogo de módulos y automatizaciones ya filtrado. Puedes destildar lo que no aplique.</p>
          {!existentes?.ventas && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.fiado_ventas} onChange={(e) => setSeleccionLote((s) => ({ ...s, fiado_ventas: e.target.checked }))} style={{ marginTop: 3 }} />
              <span>{PREGUNTA_FIADO_VENTAS}</span>
            </label>
          )}
          {!existentes?.ventas && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.metodo_pago} onChange={(e) => setSeleccionLote((s) => ({ ...s, metodo_pago: e.target.checked }))} style={{ marginTop: 3 }} />
              <span>{PREGUNTA_METODO_PAGO}</span>
            </label>
          )}
          {!existentes?.compras && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.fiado_compras} onChange={(e) => setSeleccionLote((s) => ({ ...s, fiado_compras: e.target.checked }))} style={{ marginTop: 3 }} />
              <span>{PREGUNTA_FIADO_COMPRAS}</span>
            </label>
          )}
          {!existentes?.stock && categoriaOfreceStock(categoria.clave) && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.fecha_vencimiento_stock} onChange={(e) => setSeleccionLote((s) => ({ ...s, fecha_vencimiento_stock: e.target.checked }))} style={{ marginTop: 3 }} />
              <span>{PREGUNTA_FECHA_VENCIMIENTO_STOCK}</span>
            </label>
          )}
          {!existentes?.ventas && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.delivery_ventas} onChange={(e) => setSeleccionLote((s) => ({ ...s, delivery_ventas: e.target.checked }))} style={{ marginTop: 3 }} />
              <span>{PREGUNTA_DELIVERY_VENTAS}</span>
            </label>
          )}
          {!existentes?.ventas && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.usa_mesas_ventas} onChange={(e) => setSeleccionLote((s) => ({ ...s, usa_mesas_ventas: e.target.checked }))} style={{ marginTop: 3 }} />
              <span>{PREGUNTA_USA_MESAS_VENTAS}</span>
            </label>
          )}
          {(PREGUNTAS_POR_CATEGORIA[categoria.clave] ?? [])
            .filter((p) => !p.dependeDe || seleccionLote[p.dependeDe])
            .map((p) => (
              <label key={p.clave} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
                <input type="checkbox" checked={!!seleccionLote[p.clave]} onChange={(e) => setSeleccionLote((s) => ({ ...s, [p.clave]: e.target.checked }))} style={{ marginTop: 3 }} />
                <span>{p.pregunta}</span>
              </label>
            ))}
          <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-fantasma"
              onClick={(TIPOS_NEGOCIO_POR_CATEGORIA[categoria.clave]?.length ?? 0) > 0 ? volverATipoNegocio : volverARubro}
            >
              ← Atrás
            </button>
            <button type="button" className="btn btn-primario" onClick={continuarPreguntas}>Continuar</button>
          </div>
        </div>
      )}

      {categoria && !elegida && modoLote && existentes && preguntasRespondidas && !pasoDatos && (
        <div className="tarjeta" style={{ maxWidth: 560 }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Recomendados para tu negocio</h2>
          <p className="suave pequeno">
            Destildados los que no quieras -- nacen vacíos, los puedes editar o borrar después.
            {existentes && (existentes.ventas || existentes.compras || existentes.stock) && (
              <> Ya tienes {[existentes.ventas && "Ventas", existentes.compras && "Compras", existentes.stock && "Stock"].filter(Boolean).join(", ")}, así que no se repiten.</>
            )}
          </p>

          {!existentes?.ventas && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.ventas} onChange={(e) => setSeleccionLote((s) => ({ ...s, ventas: e.target.checked }))} style={{ marginTop: 3 }} />
              <span><strong>Ventas</strong> <span className="suave pequeno">— gratis para siempre</span></span>
            </label>
          )}
          {!existentes?.compras && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.compras} onChange={(e) => setSeleccionLote((s) => ({ ...s, compras: e.target.checked }))} style={{ marginTop: 3 }} />
              <span><strong>Compras</strong> <span className="suave pequeno">— gratis para siempre</span></span>
            </label>
          )}
          {!existentes?.stock && categoriaOfreceStock(categoria.clave) && (
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
              <input type="checkbox" checked={!!seleccionLote.stock} onChange={(e) => setSeleccionLote((s) => ({ ...s, stock: e.target.checked }))} style={{ marginTop: 3 }} />
              <span><strong>Stock</strong> <span className="suave pequeno">— gratis para siempre</span></span>
            </label>
          )}
          {plantillasLoteChecklist.map((p) => {
            const descripcionRegla = descripcionReglaSugerida(p);
            return (
              <div key={p.clave}>
                <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 0" }}>
                  <input type="checkbox" checked={!!seleccionLote[p.clave]} onChange={(e) => setSeleccionLote((s) => ({ ...s, [p.clave]: e.target.checked }))} style={{ marginTop: 3 }} />
                  <span>
                    <strong>{planActivo === false ? "🔒 " : ""}{p.nombre}</strong> <span className="suave pequeno">— {p.descripcion}</span>
                  </span>
                </label>
                {descripcionRegla && seleccionLote[p.clave] && (
                  <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "4px 0 10px 30px" }}>
                    <input type="checkbox" checked={!!seleccionReglas[p.clave]} onChange={(e) => setSeleccionReglas((s) => ({ ...s, [p.clave]: e.target.checked }))} style={{ marginTop: 3 }} />
                    <span className="suave pequeno">⚡ Además, activar automáticamente: {descripcionRegla}</span>
                  </label>
                )}
                {CLAVES_ADMITEN_CREDITO.has(p.clave) && seleccionLote[p.clave] && (
                  <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "4px 0 10px 30px" }}>
                    <input type="checkbox" checked={!!seleccionCredito[p.clave]} onChange={(e) => setSeleccionCredito((s) => ({ ...s, [p.clave]: e.target.checked }))} style={{ marginTop: 3 }} />
                    <span className="suave pequeno">💳 Esto también se puede cobrar a crédito (agrega &quot;Saldo pendiente&quot;)</span>
                  </label>
                )}
              </div>
            );
          })}

          {error && <p className="alerta alerta-error" role="alert" style={{ marginTop: 10 }}>{error}</p>}

          <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-fantasma" onClick={() => setPreguntasRespondidas(false)}>
              ← Atrás
            </button>
            <button type="button" className="btn btn-fantasma" onClick={() => setModoLote(false)}>
              Prefiero elegir uno por uno
            </button>
            <button type="button" className="btn btn-fantasma" onClick={() => router.push("/dashboard")}>
              Ahora no
            </button>
            <button
              type="button"
              className="btn btn-primario"
              onClick={crearLote}
              disabled={creandoLote || activandoPrueba || Object.values(seleccionLote).every((v) => !v)}
            >
              {creandoLote
                ? "Creando..."
                : activandoPrueba
                  ? "Activando prueba gratis..."
                  : Object.entries(seleccionLote).some(
                      ([clave, marcado]) => marcado && plantillasLoteChecklist.some((p) => p.clave === clave)
                    ) && planActivo === false
                    ? "Activar prueba gratis y crear"
                    : `Crear ${Object.entries(seleccionLote).filter(([clave, marcado]) => marcado && !CLAVES_LOTE_NO_SON_MODULO.has(clave)).length} módulo(s)`}
            </button>
          </div>
        </div>
      )}

      {pasoStock && (
        <div className="tarjeta" style={{ maxWidth: 560 }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Punto de Venta</h2>
          <p className="suave pequeno">
            ¿A qué Stock asocias el Punto de Venta para descontar al vender? Si no eliges ninguno, se queda con el
            automático de siempre (puedes cambiarlo cuando quieras desde &quot;Enlaces&quot;).
          </p>
          <div className="campo">
            <label htmlFor="stock-elegido">Stock</label>
            <select id="stock-elegido" value={stockElegido} onChange={(e) => setStockElegido(e.target.value)}>
              <option value="">Dejar como está (recomendado)</option>
              {stocksParaElegir.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
            <button type="button" className="btn btn-primario" onClick={continuarDesdePasoStock} disabled={aplicandoStock}>
              {aplicandoStock ? "Guardando..." : "Continuar"}
            </button>
          </div>
        </div>
      )}

      {pasoDatos && (
        <div className="tarjeta" style={{ maxWidth: 560 }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Ya está la estructura</h2>
          <p className="suave pequeno">
            ¿Tienes un Excel con esta información? Si no, te llenamos con datos de muestra para que veas cómo funciona
            la plataforma -- los borras cuando quieras y cargas los tuyos.
          </p>

          {error && <p className="alerta alerta-error" role="alert" style={{ marginTop: 10 }}>{error}</p>}

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
            <button type="button" className="btn btn-primario btn-grande btn-bloque" onClick={irASubirExcel} disabled={generandoMuestra}>
              Sí, tengo un Excel
            </button>
            <button type="button" className="btn btn-secundario btn-grande btn-bloque" onClick={usarDatosDeMuestra} disabled={generandoMuestra}>
              {generandoMuestra ? "Generando datos de muestra..." : "No, muéstrame datos de muestra"}
            </button>
            <button type="button" className="btn btn-fantasma btn-bloque" onClick={omitirDatosDeMuestra} disabled={generandoMuestra}>
              Prefiero cargarlos yo mismo, sin muestra
            </button>
          </div>
        </div>
      )}

      {categoria && !elegida && !modoLote && (
        <>
          <button type="button" className="btn btn-fantasma" style={{ marginBottom: 14 }} onClick={() => setCategoria(null)}>
            ← Elegir otro tipo de negocio
          </button>
          <div className="grilla-tablas">
            {plantillasDeLaCategoria.map((p) => (
              <button
                key={p.clave}
                type="button"
                className="tarjeta tarjeta-tabla"
                style={{ textAlign: "left", cursor: "pointer" }}
                onClick={() => elegir(p)}
              >
                <h3>{planActivo === false ? "🔒 " : ""}{p.nombre}</h3>
                <p className="suave pequeno">{p.descripcion}</p>
              </button>
            ))}
          </div>
        </>
      )}

      {elegida && (
        <div className="tarjeta" style={{ maxWidth: 460 }}>
          <h2 style={{ fontSize: 20, marginTop: 0 }}>{elegida.nombre}</h2>
          <p className="suave pequeno">{elegida.descripcion}</p>

          {planActivo === false ? (
            <>
              <p className="alerta" role="status">
                🔒 Este módulo es parte de la prueba gratis o el plan pago. Activa tu mes de prueba para crearlo, sin costo.
              </p>
              {error && <p className="alerta alerta-error" role="alert">{error}</p>}
              <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
                <button type="button" className="btn btn-fantasma" onClick={() => setElegida(null)} disabled={activandoPrueba}>
                  Elegir otra
                </button>
                <button type="button" className="btn btn-primario" onClick={activarPrueba} disabled={activandoPrueba}>
                  {activandoPrueba ? "Activando..." : "Activar prueba gratis"}
                </button>
                <Link href="/dashboard/billing" className="btn btn-fantasma">Ver planes</Link>
              </div>
            </>
          ) : (
            <form onSubmit={crear}>
              <div className="campo">
                <label htmlFor="nombre">Nombre del módulo</label>
                <input id="nombre" value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} required />
              </div>

              {error && <p className="alerta alerta-error" role="alert">{error}</p>}

              <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
                <button type="button" className="btn btn-fantasma" onClick={() => setElegida(null)} disabled={creando}>
                  Elegir otra
                </button>
                <button type="submit" className="btn btn-primario" disabled={creando || !nombre.trim() || !empresaId}>
                  {creando ? "Creando..." : "Crear módulo"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}
