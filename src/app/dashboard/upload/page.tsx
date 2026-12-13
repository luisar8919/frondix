"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { crearClienteBrowser } from "@/lib/supabase/client";
import { tieneSuscripcionActiva } from "@/lib/suscripcion";
import { empresaDelUsuario } from "@/lib/sesion";
import { ROLES, tipoModulo, esRolProducto, type RolColumna } from "@/lib/roles";
import { esStock, esServicios } from "@/lib/stock";
import { PLANTILLAS_REPORTE, plantillasCubiertas, rolesFaltantes } from "@/lib/plantillasReporte";
import type { Columna } from "@/lib/excel-parser";

const etiquetaRol = Object.fromEntries(ROLES.map((r) => [r.valor, r.etiqueta.split(" (")[0]]));

interface GrupoDetectado {
  hojas: string[];
  nombreSugerido: string;
  columnas: Columna[];
  filasCount: number;
  filasVaciasDescartadas: number;
  confuso: boolean;
  muestra: Record<string, unknown>[];
}

// Estado editable de cada grupo/pestaña: si se incluye, su nombre y el label/rol de cada columna.
interface EdicionGrupo {
  incluir: boolean;
  nombre: string;
  columnas: { key: string; label: string; rol: RolColumna | "" }[];
  // Si esta tabla tiene columna de Producto, el usuario puede pedir que además se
  // cree un catálogo a partir de sus productos: "stock" (Producto + Cantidad,
  // para productos físicos que se cuentan) o "servicios" (Producto + Precio,
  // para membresías/matrículas/cualquier servicio sin insumos ni inventario
  // contado) -- "" si no quiere crear ninguno.
  catalogo: "" | "stock" | "servicios";
  // Si esta tabla tiene columna de Tipo de movimiento, el usuario puede pedir que
  // se divida en dos módulos (Ventas y Compras) en vez de uno mixto.
  dividir: boolean;
  // Si esta tabla tiene columnas de Monto y Costo en la MISMA fila (sin Tipo que
  // las distinga -- cada venta ya trae su costo de adquisición), el usuario puede
  // pedir separarla en Ventas y Compras en vez de una venta con un costo adentro.
  separar: boolean;
  // Nombre editable de cada mitad cuando dividir/separar está marcado -- por
  // defecto "<nombre> - Ventas"/"- Compras", el usuario los puede cambiar antes
  // de crear (en vez de tener que renombrar después desde "Editar módulo").
  nombreVentas: string;
  nombreCompras: string;
  // "nuevo" (crear un módulo) o el id de un módulo YA EXISTENTE donde cargar
  // los datos en vez de crear uno nuevo y separado. destinoNormal se usa
  // cuando NI dividir NI separar están marcados; destinoVentas/destinoCompras
  // cuando sí (cada mitad por separado); destinoStock/destinoServicios para
  // el catálogo opcional (ver "catalogo").
  destinoNormal: string;
  destinoVentas: string;
  destinoCompras: string;
  destinoStock: string;
  destinoServicios: string;
}

interface ModuloExistente {
  id: string;
  nombre: string;
}

// "nuevo" por defecto -- aunque haya una sola coincidencia estructural (ej. un
// módulo de Ventas ya existente), no se puede saber si son el MISMO negocio o
// dos negocios distintos con la misma forma de tabla. Cargar en un módulo
// existente por accidente mezcla datos de golpe; crear uno nuevo de más se
// borra en 2 clics. El usuario sigue pudiendo elegir "Cargar en X" a mano con
// el selector.
//
// Única excepción: `preferidosIds` trae los módulos que ACABAN de crearse en
// el mismo onboarding (ver ?acoplar= en UploadForm, que llega desde el "¿Tienes
// un Excel?" de /dashboard/modulos/nuevo) -- ahí sí sabemos con certeza que es
// el mismo negocio, así que se preselecciona ese en vez de "nuevo" (si hay
// varios candidatos del mismo tipo, se prioriza el de nombre igual al de esta
// hoja). Evita el duplicado real reportado ("Membresías (2)" en vez de cargar
// en la "Membresías" vacía que ya existía).
//
// Mismo motivo cuando NO hay preferidosIds (ej. se llega a "Subir Excel" desde
// el menú principal, no desde el onboarding): si esta empresa tiene un único
// módulo existente de ese tipo, no hay ambigüedad real que elegir -- es el
// mismo "Falta configurar..." reportado con Farmacia (el Stock vacío que creó
// el asistente de "Agregar módulo" quedaba huérfano, y la carga creaba un
// "Stock" nuevo al lado). Con 2+ candidatos sí puede ser una 2da línea de
// negocio real dentro de la misma empresa, así que se deja en "nuevo".
function destinoPorDefecto(lista: ModuloExistente[], preferidosIds: Set<string>, nombreGrupo: string): string {
  const candidatos = lista.filter((m) => preferidosIds.has(m.id));
  if (candidatos.length > 0) {
    const exacto = candidatos.find((m) => m.nombre.trim().toLowerCase() === nombreGrupo.trim().toLowerCase());
    return (exacto ?? candidatos[0]).id;
  }
  if (lista.length === 1) return lista[0].id;
  return "nuevo";
}

// Selector "Crear un módulo nuevo" vs "Cargar en <módulo ya existente>" --
// no se dibuja nada si no hay ningún módulo existente con quien acoplar.
function SelectorDestino({
  etiqueta,
  lista,
  valor,
  onChange,
}: {
  etiqueta: string;
  lista: ModuloExistente[];
  valor: string;
  onChange: (v: string) => void;
}) {
  if (lista.length === 0) return null;
  return (
    <div className="campo" style={{ margin: "10px 0 0", maxWidth: 380 }}>
      <label className="pequeno">{etiqueta}</label>
      <select value={valor} onChange={(e) => onChange(e.target.value)}>
        <option value="nuevo">Crear un módulo nuevo</option>
        {lista.map((m) => (
          <option key={m.id} value={m.id}>
            Cargar en &quot;{m.nombre}&quot;
          </option>
        ))}
      </select>
    </div>
  );
}

interface ModuloCreado {
  datasetId: string;
  nombre: string;
  hojas: string[];
  filasImportadas: number;
}

// Dos pistas simples por el nombre de la pestaña: si parece un reporte ya armado
// (Frondix ya arma eso solo, en Reportes) o si parece un inventario (Stock), para
// sugerir -- sin armarlo automáticamente, es solo un aviso -- que se puede alimentar
// cruzando los productos que ya se vendieron en Ventas.
const pareceReporte = (hojas: string[]) => hojas.find((h) => /reporte|resumen|dashboard|kpi|caja|flujo/i.test(h));
const pareceStock = (hojas: string[]) => hojas.find((h) => /stock|inventario/i.test(h));

const aEdicion = (
  g: GrupoDetectado,
  existentes: { ventas: ModuloExistente[]; compras: ModuloExistente[]; stock: ModuloExistente[]; servicios: ModuloExistente[] },
  preferidosIds: Set<string>
): EdicionGrupo => {
  const roles = g.columnas.map((c) => c.rol);
  const tieneTipo = roles.includes("tipo_movimiento");
  const tieneContraparte = roles.includes("cliente") || roles.includes("proveedor");
  const tieneMontoYCosto = roles.includes("monto") && roles.includes("costo");
  const tipo = tipoModulo(roles, g.nombreSugerido);
  const dividir = tieneTipo;
  const separar = !tieneTipo && !tieneContraparte && tieneMontoYCosto;
  // Punto de Venta necesita el Producto enlazado a un catálogo (Stock o
  // Servicios) para poder mostrar precios -- sin enlace, no tiene de dónde
  // sacar qué mostrar. Por defecto se sugiere "servicios" si la tabla tiene
  // columna Estado (patrón de servicios: membresías, matrículas, reservas --
  // el "producto" ahí es un concepto, no algo físico que se cuenta), y
  // "stock" si no (retail real). El usuario elige explícito con el botón de
  // abajo -- nunca se fuerza un tipo sobre otro.
  const puedeCrearCatalogo = roles.some(esRolProducto) && (tipo === "ventas" || tipo === "compras");
  const catalogo: EdicionGrupo["catalogo"] = puedeCrearCatalogo
    ? (roles.includes("servicio") || roles.includes("estado") ? "servicios" : "stock")
    : "";
  return {
    // Un reporte ya armado no hace falta cargarlo (Frondix arma ese mismo resumen
    // solo, en Reportes): se deja desmarcado por defecto, el usuario lo puede marcar igual.
    incluir: !pareceReporte(g.hojas),
    nombre: g.nombreSugerido,
    columnas: g.columnas.map((c) => ({ key: c.key, label: c.label, rol: (c.rol ?? "") as RolColumna | "" })),
    catalogo,
    dividir,
    // Separar en Ventas/Compras es para una tabla AMBIGUA de verdad (Monto y Costo
    // juntos, sin Cliente ni Proveedor que digan de qué lado está). Si la tabla ya
    // trae Cliente o Proveedor, ya se sabe que es una sola cosa (una Venta o una
    // Compra con su costo adentro, como las plantillas de Ventas/Compras de
    // Frondix) -- separarla solo duplica el módulo en dos mitades inútiles.
    separar,
    nombreVentas: `${g.nombreSugerido} - Ventas`,
    nombreCompras: `${g.nombreSugerido} - Compras`,
    // Por defecto, si ya existe (exactamente) un módulo del tipo que esto va a
    // producir, se acopla ahí en vez de crear uno nuevo y separado -- pedido
    // explícito: "que se acoplara a los ya existentes... si no existieran, los
    // crearía con la estructura propuesta".
    destinoNormal: !dividir && !separar
      ? tipo === "ventas" ? destinoPorDefecto(existentes.ventas, preferidosIds, g.nombreSugerido)
        : tipo === "compras" ? destinoPorDefecto(existentes.compras, preferidosIds, g.nombreSugerido)
          // Una pestaña ya reconocida como Stock (ver pareceStock, misma señal
          // que dispara el aviso "Detectamos una pestaña de Stock" de abajo)
          // cae en tipoModulo() === "otro" -- no tiene Cliente/Monto -- así que
          // sin este caso nunca entraba a destinoPorDefecto y siempre creaba un
          // módulo nuevo, aunque ya existiera uno de Stock para acoplar.
          : pareceStock(g.hojas) ? destinoPorDefecto(existentes.stock, preferidosIds, g.nombreSugerido)
            : "nuevo"
      : "nuevo",
    destinoVentas: dividir || separar ? destinoPorDefecto(existentes.ventas, preferidosIds, g.nombreSugerido) : "nuevo",
    destinoCompras: dividir || separar ? destinoPorDefecto(existentes.compras, preferidosIds, g.nombreSugerido) : "nuevo",
    destinoStock: catalogo === "stock" ? destinoPorDefecto(existentes.stock, preferidosIds, g.nombreSugerido) : "nuevo",
    destinoServicios: catalogo === "servicios" ? destinoPorDefecto(existentes.servicios, preferidosIds, g.nombreSugerido) : "nuevo",
  };
};

export default function UploadPage() {
  return (
    <Suspense fallback={null}>
      <UploadForm />
    </Suspense>
  );
}

function UploadForm() {
  const router = useRouter();
  // Módulos recién creados por el onboarding ("¿Tienes un Excel?", ver
  // /dashboard/modulos/nuevo) -- si una hoja de este Excel clasifica igual
  // que uno de esos, se preselecciona como destino en vez de "nuevo".
  const preferidosIds = new Set((useSearchParams().get("acoplar") ?? "").split(",").filter(Boolean));
  const [archivo, setArchivo] = useState<File | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [grupos, setGrupos] = useState<GrupoDetectado[] | null>(null);
  const [hojasOmitidas, setHojasOmitidas] = useState<string[]>([]);
  const [ediciones, setEdiciones] = useState<EdicionGrupo[]>([]);
  const [pestanaActiva, setPestanaActiva] = useState(0);
  const [sugiriendoIA, setSugiriendoIA] = useState<number | null>(null);
  const [resultado, setResultado] = useState<{ tablas: ModuloCreado[]; avisos?: string[] } | null>(null);
  // Vista previa de cada módulo recién creado (hasta 5 filas, con el nombre
  // real de cada columna) -- incluye tablas maestras de Clientes/Categorías
  // que el servidor crea solas, para que nunca sean una sorpresa (ver
  // "Deshacer todo" más abajo, por si alguna no hacía falta).
  const [muestras, setMuestras] = useState<Record<string, { columnas: Columna[]; filas: Record<string, unknown>[] }>>({});
  const [deshaciendo, setDeshaciendo] = useState(false);
  // Copia de grupos/ediciones justo antes de limpiarlos al crear -- "Deshacer
  // todo" los repone para volver a la pantalla de revisar/editar con los
  // mismos datos, en vez de mandar a elegir el archivo de cero otra vez.
  const [respaldo, setRespaldo] = useState<{ grupos: GrupoDetectado[]; ediciones: EdicionGrupo[] } | null>(null);
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [planActivo, setPlanActivo] = useState<boolean | null>(null);
  // Copia en ref de modulosExistentes (abajo) -- onArchivoElegido la lee para
  // armar los destinos por defecto. Si el usuario elige el archivo antes de
  // que la consulta de abajo termine, leer el STATE ahí adentro usaría el
  // valor vacío inicial (closure obsoleta, no hay re-render que lo actualice
  // a tiempo) y la preselección por ?acoplar= nunca encontraba candidatos --
  // bug real reportado (seguía creando "Membresías (2)" en vez de cargar en
  // la ya existente). Una ref no depende de un re-render: se actualiza apenas
  // llega la respuesta, sin importar cuándo se la lea.
  const modulosExistentesRef = useRef<{ ventas: ModuloExistente[]; compras: ModuloExistente[]; stock: ModuloExistente[]; servicios: ModuloExistente[] }>({
    ventas: [],
    compras: [],
    stock: [],
    servicios: [],
  });
  // Módulos que ya existen en la empresa, por tipo -- para avisar si lo que se está
  // por crear choca con algo que ya tienes (dos fuentes de módulos distintas: el
  // selector por rubro del onboarding y esta carga de Excel no se coordinan solas,
  // ver dashboard/modulos/nuevo/page.tsx).
  const [modulosExistentes, setModulosExistentes] = useState<{ ventas: ModuloExistente[]; compras: ModuloExistente[]; stock: ModuloExistente[]; servicios: ModuloExistente[] }>({
    ventas: [],
    compras: [],
    stock: [],
    servicios: [],
  });

  useEffect(() => {
    const supabase = crearClienteBrowser();
    (async () => {
      const r = await empresaDelUsuario(supabase);
      if (!r.ok) return; // silencioso al cargar la página; se vuelve a chequear (con aviso) al confirmar
      setEmpresaId(r.empresaId);
      setPlanActivo(await tieneSuscripcionActiva(supabase, r.empresaId));

      const { data: datasetsCrudos } = await supabase.from("datasets").select("id, nombre, columnas").eq("empresa_id", r.empresaId);
      const ventas: ModuloExistente[] = [], compras: ModuloExistente[] = [], stock: ModuloExistente[] = [], servicios: ModuloExistente[] = [];
      for (const d of datasetsCrudos ?? []) {
        const cols = d.columnas as Columna[];
        const tipo = tipoModulo(cols.map((c) => c.rol), d.nombre);
        if (tipo === "ventas") ventas.push({ id: d.id, nombre: d.nombre });
        else if (tipo === "compras") compras.push({ id: d.id, nombre: d.nombre });
        if (esStock(cols)) stock.push({ id: d.id, nombre: d.nombre });
        if (esServicios(cols)) servicios.push({ id: d.id, nombre: d.nombre });
      }
      const datos = { ventas, compras, stock, servicios };
      modulosExistentesRef.current = datos;
      setModulosExistentes(datos);
    })();
  }, []);

  async function onArchivoElegido(file: File | null) {
    setArchivo(file);
    setGrupos(null);
    setResultado(null);
    setError(null);
    setPestanaActiva(0);
    if (!file) return;

    try {
      const form = new FormData();
      form.append("archivo", file);
      const res = await fetch("/api/upload/grupos", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "No se pudo leer el archivo");

      setGrupos(body.grupos);
      setHojasOmitidas(body.hojasOmitidas ?? []);
      setEdiciones((body.grupos as GrupoDetectado[]).map((g) => aEdicion(g, modulosExistentesRef.current, preferidosIds)));
    } catch {
      setError("No se pudo leer el archivo. Revisa tu conexión e intenta de nuevo.");
    }
  }

  function cambiarGrupo(i: number, parche: Partial<EdicionGrupo>) {
    setEdiciones((eds) => eds.map((e, j) => (j === i ? { ...e, ...parche } : e)));
  }

  function cambiarColumna(gi: number, key: string, parche: Partial<EdicionGrupo["columnas"][number]>) {
    setEdiciones((eds) =>
      eds.map((e, j) => (j !== gi ? e : { ...e, columnas: e.columnas.map((c) => (c.key === key ? { ...c, ...parche } : c)) }))
    );
  }

  async function sugerirConIA(gi: number) {
    if (!archivo || !empresaId) return;
    setSugiriendoIA(gi);
    setError(null);
    try {
      const form = new FormData();
      form.append("archivo", archivo);
      form.append("grupoIndex", String(gi));
      form.append("empresaId", empresaId);
      const res = await fetch("/api/upload/sugerir-ia", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "No se pudo obtener la sugerencia de IA");
      const sugeridas: { key: string; label: string; rol: string | null }[] = body.columnas;
      cambiarGrupo(gi, {
        columnas: ediciones[gi].columnas.map((c) => {
          const s = sugeridas.find((x) => x.key === c.key);
          return s ? { ...c, label: s.label, rol: (s.rol ?? "") as RolColumna | "" } : c;
        }),
      });
    } catch {
      setError("No se pudo obtener la sugerencia de IA. Intenta de nuevo.");
    } finally {
      setSugiriendoIA(null);
    }
  }

  async function onConfirmar() {
    if (!archivo) return;
    setCargando(true);
    setError(null);

    try {
      const supabase = crearClienteBrowser();
      const sesion = await empresaDelUsuario(supabase);
      if (!sesion.ok) return setError(sesion.error);

      const form = new FormData();
      form.append("archivo", archivo);
      form.append("empresaId", sesion.empresaId);
      form.append(
        "seleccion",
        JSON.stringify(
          ediciones.map((e) => ({
            incluir: e.incluir,
            nombre: e.nombre,
            columnas: e.columnas.map((c) => ({ key: c.key, label: c.label, rol: c.rol || null })),
            catalogo: e.catalogo || undefined,
            dividir: e.dividir,
            separar: e.separar,
            nombreVentas: e.nombreVentas,
            nombreCompras: e.nombreCompras,
            destinoNormal: e.destinoNormal,
            destinoVentas: e.destinoVentas,
            destinoCompras: e.destinoCompras,
            destinoStock: e.destinoStock,
            destinoServicios: e.destinoServicios,
          }))
        )
      );

      // Sin esto, un servidor que nunca contesta (cuelgue, timeout silencioso) deja el
      // botón en "Creando..." para siempre: a los 30 s se cancela sola y avisa.
      const controlador = new AbortController();
      const limite = setTimeout(() => controlador.abort(), 30000);
      let res: Response;
      try {
        res = await fetch("/api/upload/auto", { method: "POST", body: form, signal: controlador.signal });
      } finally {
        clearTimeout(limite);
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setError(body.error ?? `El servidor no pudo procesar el archivo (código ${res.status}). Si es un archivo grande, prueba dividirlo en partes.`);
      // Mismo criterio que "esServicios" en aEdicion(): avisar, SOLO una vez por
      // carga, cuando algún módulo incluido es de servicios (Ventas con Estado,
      // ej. citas/reservas/delivery) -- el Stock que se le crea solo registra
      // los NOMBRES de servicio, no sirve para un insumo real que de verdad se
      // gasta (ej. el líquido de un masaje); ese va en OTRO módulo de Stock.
      const hayServicios = ediciones.some(
        (e) => e.incluir && tipoModulo(e.columnas.map((c) => c.rol || null), e.nombre) === "ventas" && e.columnas.some((c) => c.rol === "estado")
      );
      setResultado({
        ...body,
        avisos: hayServicios
          ? [
              ...(body.avisos ?? []),
              "💡 Si alguno de tus servicios usa un insumo real (ej. un masaje gasta líquido), enlaza su Producto a un módulo de Stock de insumos y activa \"Descontar insumos de una receta por cada venta\" desde Automatizaciones.",
            ]
          : body.avisos,
      });
      setRespaldo(grupos ? { grupos, ediciones } : null);
      setGrupos(null);
      cargarMuestras(body.tablas ?? []);
      // La barra (Módulos) y cualquier otra cosa que el layout calculó en el
      // servidor quedan congeladas en lo que había ANTES de esta carga -- Next.js
      // no vuelve a correr un layout compartido en navegaciones del lado del
      // cliente. router.refresh() lo fuerza, así "Módulos" ya no se ve bloqueado
      // ni desactualizado al tocar cualquier Link de acá en adelante.
      router.refresh();
    } catch (e) {
      setError(e instanceof DOMException && e.name === "AbortError"
        ? "El servidor tardó demasiado en responder (más de 30 s) y se canceló. Intenta de nuevo o avisa si sigue pasando."
        : "No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setCargando(false);
    }
  }

  // Trae hasta 5 filas reales de cada módulo recién creado (incluidas las
  // tablas maestras de Clientes/Categorías que el servidor arma solo) para
  // que "Listo: se crearon N módulos" no sea una lista de nombres a ciegas.
  // Mejor esfuerzo: si alguna consulta falla, esa tarjeta se ve sin muestra
  // en vez de romper toda la pantalla de resultado.
  async function cargarMuestras(tablas: ModuloCreado[]) {
    const supabase = crearClienteBrowser();
    const entradas = await Promise.all(
      tablas.map(async (t) => {
        const [{ data: ds }, { data: regs }] = await Promise.all([
          supabase.from("datasets").select("columnas").eq("id", t.datasetId).single(),
          supabase.from("records").select("data").eq("dataset_id", t.datasetId).limit(5),
        ]);
        if (!ds) return null;
        return [t.datasetId, { columnas: ds.columnas as Columna[], filas: (regs ?? []).map((r) => r.data as Record<string, unknown>) }] as const;
      })
    );
    setMuestras(Object.fromEntries(entradas.filter((e): e is NonNullable<typeof e> => e !== null)));
  }

  // "No quedó como esperaba": borra TODO lo que esta carga acaba de crear
  // (incluidas las tablas maestras de Clientes/Categorías) y vuelve a la
  // pantalla de revisar/editar con los mismos datos, para ajustar destino o
  // columnas y reintentar -- reusa el DELETE de un solo módulo que ya existe
  // (con confirmar:true), nunca se inventó borrado en lote nuevo.
  async function deshacerTodo() {
    if (!resultado) return;
    setDeshaciendo(true);
    setError(null);
    try {
      for (const t of resultado.tablas) {
        const res = await fetch(`/api/datasets/${t.datasetId}`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmar: true }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? `No se pudo deshacer "${t.nombre}". Lo demás ya se borró; revisa qué quedó desde "Módulos".`);
          return;
        }
      }
      setResultado(null);
      setMuestras({});
      if (respaldo) {
        setGrupos(respaldo.grupos);
        setEdiciones(respaldo.ediciones);
      }
      setRespaldo(null);
      router.refresh();
    } finally {
      setDeshaciendo(false);
    }
  }

  const hayIncluidos = ediciones.some((e) => e.incluir);
  // Mismo cálculo que modulosNuevos en /api/upload/auto: dividir/separar
  // reemplazan 1 módulo por 2, +1 neto cada uno; el catálogo (Stock o
  // Servicios) suma 1 más; y las tablas maestras de Clientes/Proveedores/
  // Categoría (que SÍ se cuentan ahí contra el tope del plan) también se
  // estiman acá, mismo criterio por grupo.
  const incluidos = ediciones.filter((e) => e.incluir);
  let hayCategoria = false;
  const maestrosPorGrupo = incluidos.reduce((suma, e) => {
    const roles = new Set(e.columnas.map((c) => c.rol));
    if (roles.has("categoria")) hayCategoria = true;
    if (e.dividir) return suma + (roles.has("cliente") ? 1 : 0) + (roles.has("proveedor") ? 1 : 0);
    return suma + (roles.has("cliente") || roles.has("proveedor") ? 1 : 0);
  }, 0);
  // Un grupo acoplado a un módulo ya existente no suma a este conteo (no crea
  // un dataset nuevo ahí) -- mismo criterio que el pre-chequeo del servidor.
  const esNuevo = (destino: string) => destino === "nuevo";
  const cantidadModulosAcrear =
    incluidos.reduce((suma, e) => {
      if (e.dividir || e.separar) return suma + (esNuevo(e.destinoVentas) ? 1 : 0) + (esNuevo(e.destinoCompras) ? 1 : 0);
      return suma + (esNuevo(e.destinoNormal) ? 1 : 0);
    }, 0) +
    incluidos.filter((e) => (e.catalogo === "stock" && esNuevo(e.destinoStock)) || (e.catalogo === "servicios" && esNuevo(e.destinoServicios))).length +
    maestrosPorGrupo +
    (hayCategoria ? 1 : 0);
  const g = grupos?.[pestanaActiva];
  const ed = ediciones[pestanaActiva];

  return (
    <>
      <div className="panel-cabecera">
        <div>
          <h1>Subir Excel</h1>
          <p className="suave" style={{ maxWidth: "62ch" }}>
            Sube tu archivo: detectamos las hojas que se parecen y te proponemos un módulo por cada una. Revisa
            cada pestaña, elige cuáles quieres cargar y confirma qué significa cada columna antes de crear nada.
          </p>
        </div>
      </div>

      {!grupos && !resultado && (
        <div className="tarjeta" style={{ maxWidth: 760 }}>
          <p className="suave pequeno" style={{ marginTop: 0 }}>
            ¿No tienes un Excel? <Link href="/dashboard/modulos/nuevo">Elige tu rubro</Link> y armamos las tablas por ti.
          </p>
          <label htmlFor="archivo">Tu archivo de Excel</label>
          <input
            id="archivo"
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => onArchivoElegido(e.target.files?.[0] ?? null)}
          />
          <p className="ayuda">Formatos: .xlsx, .xls o .csv</p>
          {error && <p className="alerta alerta-error" role="alert" style={{ marginTop: 14 }}>{error}</p>}
        </div>
      )}

      {grupos && g && ed && (
        <>
          {error && <p className="alerta alerta-error" role="alert">{error}</p>}
          {hojasOmitidas.length > 0 && (
            <p className="alerta alerta-aviso">
              No se pudieron agrupar (había más de 3 estructuras distintas): {hojasOmitidas.join(", ")}.
            </p>
          )}

          <div role="tablist" aria-label="Módulos detectados" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            {grupos.map((grupo, gi) => (
              <button
                key={gi}
                type="button"
                role="tab"
                aria-selected={gi === pestanaActiva}
                onClick={() => setPestanaActiva(gi)}
                className={`btn ${gi === pestanaActiva ? "btn-primario" : "btn-secundario"}`}
                style={{ opacity: ediciones[gi].incluir ? 1 : 0.5, display: "flex", alignItems: "center", gap: 8 }}
              >
                <input
                  type="checkbox"
                  checked={ediciones[gi].incluir}
                  onChange={(e) => {
                    e.stopPropagation();
                    cambiarGrupo(gi, { incluir: e.target.checked });
                  }}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Incluir ${ediciones[gi].nombre}`}
                />
                {ediciones[gi].nombre || `Módulo ${gi + 1}`}
              </button>
            ))}
          </div>

          <div className="tarjeta" style={{ marginBottom: 16, opacity: ed.incluir ? 1 : 0.6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div className="campo" style={{ margin: 0, maxWidth: 320 }}>
                <label htmlFor="nombre-modulo">Nombre del módulo</label>
                <input
                  id="nombre-modulo"
                  value={ed.nombre}
                  onChange={(e) => cambiarGrupo(pestanaActiva, { nombre: e.target.value })}
                  maxLength={120}
                />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={ed.incluir} onChange={(e) => cambiarGrupo(pestanaActiva, { incluir: e.target.checked })} />
                Cargar este módulo
              </label>
              <span className="suave pequeno">{g.filasCount} filas, de: {g.hojas.join(", ")}</span>
            </div>

            {ed.incluir && !ed.dividir && !ed.separar && (() => {
              const tipoEd = tipoModulo(ed.columnas.map((c) => c.rol || null), ed.nombre);
              const esStockEd = tipoEd === "otro" && pareceStock(g.hojas);
              const etiquetaTipo = tipoEd === "ventas" ? "Ventas" : tipoEd === "compras" ? "Compras" : esStockEd ? "Stock" : null;
              if (!etiquetaTipo) return null;
              const lista = tipoEd === "ventas" ? modulosExistentes.ventas : tipoEd === "compras" ? modulosExistentes.compras : modulosExistentes.stock;
              if (lista.length === 0) return null;
              return (
                <SelectorDestino
                  etiqueta={`Ya tienes un módulo de ${etiquetaTipo} -- ¿cargar los datos ahí, o crear uno nuevo y separado?`}
                  lista={lista}
                  valor={ed.destinoNormal}
                  onChange={(v) => cambiarGrupo(pestanaActiva, { destinoNormal: v })}
                />
              );
            })()}

            {g.filasVaciasDescartadas > 0 && ed.incluir && (
              <p className="suave pequeno" style={{ marginTop: 10 }}>
                Ojo: dejamos fuera {g.filasVaciasDescartadas === 1 ? "1 fila que estaba" : `${g.filasVaciasDescartadas} filas que estaban`} completamente vacía{g.filasVaciasDescartadas === 1 ? "" : "s"} en el Excel.
                No pasa nada, no se van a cargar y así tu tabla queda limpia.
              </p>
            )}

            {pareceReporte(g.hojas) && (
              <p className="alerta alerta-aviso" style={{ marginTop: 14 }}>
                La pestaña &quot;{pareceReporte(g.hojas)}&quot; parece ser un reporte ya armado (no datos sueltos de
                cada venta). Frondix arma ese mismo tipo de resumen solo, a partir de tus ventas, en la pestaña
                Reportes — por eso la dejamos sin marcar para cargar. Puedes marcarla igual si de verdad la
                quieres como tabla.
              </p>
            )}

            {ed.incluir && !pareceReporte(g.hojas) && pareceStock(g.hojas) && (
              <p className="alerta alerta-aviso" style={{ marginTop: 14 }}>
                Detectamos una pestaña de Stock. También se puede armar cruzando los productos que ya vendiste
                en tus módulos de Ventas (cuántas unidades de cada uno).
              </p>
            )}

            {ed.incluir && ed.columnas.some((c) => c.rol === "tipo_movimiento") && (
              <div className="alerta alerta-aviso" style={{ marginTop: 14 }}>
                <p style={{ margin: 0 }}>
                  Esta tabla parece mezclar ventas y compras en las mismas filas. Se puede dividir en dos módulos
                  (Ventas y Compras) en vez de uno solo -- de paso, a cada venta le completamos el costo con el
                  monto de la compra más reciente del mismo producto, cuando la venta no traía uno propio.
                </p>
                <button
                  type="button"
                  className={`btn ${ed.dividir ? "btn-primario" : "btn-secundario"}`}
                  style={{ marginTop: 10, padding: "4px 14px" }}
                  onClick={() => cambiarGrupo(pestanaActiva, { dividir: !ed.dividir })}
                >
                  {ed.dividir ? "✓ Se va a dividir en Ventas y Compras" : "Dividir en Ventas y Compras"}
                </button>
                {ed.dividir && (
                  <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                    <div className="campo" style={{ margin: 0, flex: "1 1 200px" }}>
                      <label htmlFor="nombre-ventas-dividir" className="pequeno">Nombre del módulo de Ventas</label>
                      <input id="nombre-ventas-dividir" value={ed.nombreVentas} maxLength={120} onChange={(e) => cambiarGrupo(pestanaActiva, { nombreVentas: e.target.value })} />
                    </div>
                    <div className="campo" style={{ margin: 0, flex: "1 1 200px" }}>
                      <label htmlFor="nombre-compras-dividir" className="pequeno">Nombre del módulo de Compras</label>
                      <input id="nombre-compras-dividir" value={ed.nombreCompras} maxLength={120} onChange={(e) => cambiarGrupo(pestanaActiva, { nombreCompras: e.target.value })} />
                    </div>
                  </div>
                )}
                {ed.dividir && (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <SelectorDestino etiqueta="Ventas" lista={modulosExistentes.ventas} valor={ed.destinoVentas} onChange={(v) => cambiarGrupo(pestanaActiva, { destinoVentas: v })} />
                    <SelectorDestino etiqueta="Compras" lista={modulosExistentes.compras} valor={ed.destinoCompras} onChange={(v) => cambiarGrupo(pestanaActiva, { destinoCompras: v })} />
                  </div>
                )}
              </div>
            )}

            {ed.incluir &&
              !ed.columnas.some((c) => c.rol === "tipo_movimiento") &&
              ed.columnas.some((c) => c.rol === "monto") &&
              ed.columnas.some((c) => c.rol === "costo") && (
                <div className="alerta alerta-aviso" style={{ marginTop: 14 }}>
                  <p style={{ margin: 0 }}>
                    Cada fila de esta tabla trae tanto el monto de venta como el costo de adquisición juntos. Se
                    puede separar en dos módulos: Ventas (producto, monto, cliente si hay, cantidad) y Compras
                    (producto, costo como monto, proveedor si hay, cantidad). Sin columna de cantidad, se usa 1
                    por fila.
                  </p>
                  <button
                    type="button"
                    className={`btn ${ed.separar ? "btn-primario" : "btn-secundario"}`}
                    style={{ marginTop: 10, padding: "4px 14px" }}
                    onClick={() => cambiarGrupo(pestanaActiva, { separar: !ed.separar })}
                  >
                    {ed.separar ? "✓ Se va a separar en Ventas y Compras" : "Separar en Ventas y Compras"}
                  </button>
                  {ed.separar && (
                    <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                      <div className="campo" style={{ margin: 0, flex: "1 1 200px" }}>
                        <label htmlFor="nombre-ventas-separar" className="pequeno">Nombre del módulo de Ventas</label>
                        <input id="nombre-ventas-separar" value={ed.nombreVentas} maxLength={120} onChange={(e) => cambiarGrupo(pestanaActiva, { nombreVentas: e.target.value })} />
                      </div>
                      <div className="campo" style={{ margin: 0, flex: "1 1 200px" }}>
                        <label htmlFor="nombre-compras-separar" className="pequeno">Nombre del módulo de Compras</label>
                        <input id="nombre-compras-separar" value={ed.nombreCompras} maxLength={120} onChange={(e) => cambiarGrupo(pestanaActiva, { nombreCompras: e.target.value })} />
                      </div>
                    </div>
                  )}
                  {ed.separar && (
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <SelectorDestino etiqueta="Ventas" lista={modulosExistentes.ventas} valor={ed.destinoVentas} onChange={(v) => cambiarGrupo(pestanaActiva, { destinoVentas: v })} />
                      <SelectorDestino etiqueta="Compras" lista={modulosExistentes.compras} valor={ed.destinoCompras} onChange={(v) => cambiarGrupo(pestanaActiva, { destinoCompras: v })} />
                    </div>
                  )}
                </div>
              )}

            {ed.incluir && !pareceReporte(g.hojas) && !pareceStock(g.hojas) && ed.columnas.some((c) => esRolProducto(c.rol)) && (
              <div className="alerta alerta-aviso" style={{ marginTop: 14 }}>
                <p style={{ margin: 0 }}>
                  Como esta tabla tiene columna de Producto, también puedes crear un catálogo con esos valores,
                  enlazado al Producto de esta tabla: elige <strong>Productos</strong> si son artículos físicos que se
                  cuentan (la cantidad empieza en 0), o <strong>Servicios</strong> si son membresías, planes o
                  cualquier cosa que no se cuenta como inventario (trae el precio que ya está en esta tabla).
                </p>
                <div className="campo" style={{ margin: "10px 0 0", maxWidth: 380 }}>
                  <select
                    value={ed.catalogo === "stock" ? `stock:${ed.destinoStock}` : ed.catalogo === "servicios" ? `servicios:${ed.destinoServicios}` : ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) { cambiarGrupo(pestanaActiva, { catalogo: "" }); return; }
                      const [tipo, destino] = v.split(":");
                      if (tipo === "stock") cambiarGrupo(pestanaActiva, { catalogo: "stock", destinoStock: destino });
                      else cambiarGrupo(pestanaActiva, { catalogo: "servicios", destinoServicios: destino });
                    }}
                  >
                    <option value="">No crear catálogo</option>
                    <optgroup label="Productos (Stock)">
                      <option value="stock:nuevo">Crear un módulo nuevo de Stock</option>
                      {modulosExistentes.stock.map((m) => (
                        <option key={m.id} value={`stock:${m.id}`}>Cargar en &quot;{m.nombre}&quot;</option>
                      ))}
                    </optgroup>
                    <optgroup label="Servicios">
                      <option value="servicios:nuevo">Crear un módulo nuevo de Servicios</option>
                      {modulosExistentes.servicios.map((m) => (
                        <option key={m.id} value={`servicios:${m.id}`}>Cargar en &quot;{m.nombre}&quot;</option>
                      ))}
                    </optgroup>
                  </select>
                </div>
                {ed.catalogo === "stock" && ed.destinoStock === "nuevo" && (
                  <p className="suave pequeno" style={{ marginTop: 8 }}>
                    💡 Después de crearlo, entra a ese módulo y marca desde cuántas unidades quieres que Frondix te
                    avise antes de que se te agote un producto.
                  </p>
                )}
              </div>
            )}

            {g.confuso && ed.incluir && (
              <p className="alerta alerta-aviso" style={{ marginTop: 14 }}>
                No reconocimos bien esta estructura.{" "}
                {planActivo ? (
                  <button type="button" className="btn btn-fantasma" style={{ padding: "2px 10px" }} onClick={() => sugerirConIA(pestanaActiva)} disabled={sugiriendoIA === pestanaActiva}>
                    {sugiriendoIA === pestanaActiva ? "Pensando..." : "Sugerir con IA"}
                  </button>
                ) : (
                  <>
                    Puedes revisar y elegir las columnas a mano abajo, o{" "}
                    <Link href="/dashboard/billing">activa el plan pago</Link> para que la IA te la sugiera.
                  </>
                )}
              </p>
            )}

            {ed.incluir && (
              <div style={{ marginTop: 14 }}>
                <h3 style={{ fontSize: 16, marginBottom: 10 }}>Revisa las columnas</h3>
                {ed.columnas.map((c) => {
                  const sospechosa = g.columnas.find((gc) => gc.key === c.key)?.sospechosa;
                  return (
                    <div key={c.key} style={{ marginBottom: sospechosa ? 6 : 0 }}>
                      <div className="fila-columna" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1.4fr)" }}>
                        <input
                          value={c.label}
                          maxLength={60}
                          onChange={(e) => cambiarColumna(pestanaActiva, c.key, { label: e.target.value })}
                          aria-label={`Nombre de la columna ${c.key}`}
                        />
                        <select
                          value={c.rol}
                          onChange={(e) => cambiarColumna(pestanaActiva, c.key, { rol: e.target.value as RolColumna | "" })}
                          aria-label={`Qué significa ${c.label || c.key}`}
                        >
                          <option value="">Sin significado especial</option>
                          {ROLES.map((r) => <option key={r.valor} value={r.valor}>{r.etiqueta}</option>)}
                        </select>
                      </div>
                      {sospechosa && (
                        <p className="suave pequeno" style={{ margin: "4px 0 0" }}>
                          Aquí no estamos muy seguros del nombre, ¿le echas un vistazo? Puedes escribir el que prefieras arriba.
                        </p>
                      )}
                    </div>
                  );
                })}
                <p className="ayuda">
                  Indica qué significa cada columna (monto, fecha, cliente...) para que el asistente pueda
                  armarte resúmenes y avisos. Puedes dejarlas sin significado especial.
                </p>

                {(() => {
                  const roles = ed.columnas.map((c) => c.rol);
                  const cubiertas = plantillasCubiertas(roles);
                  const idsCubiertas = new Set(cubiertas.map((p) => p.id));
                  const aUnPaso = PLANTILLAS_REPORTE.filter((p) => {
                    if (idsCubiertas.has(p.id)) return false;
                    const faltan = rolesFaltantes(p, roles);
                    return faltan.length > 0 && faltan.length < p.rolesNecesarios.length;
                  });
                  if (cubiertas.length === 0 && aUnPaso.length === 0) return null;
                  return (
                    <div style={{ marginTop: 18 }}>
                      <h3 style={{ fontSize: 16, marginBottom: 10 }}>Reportes que se van a armar con esto</h3>
                      {cubiertas.map((p) => (
                        <p key={p.id} className="pequeno" style={{ margin: "4px 0" }}>
                          <strong style={{ color: "var(--verde-700)" }}>✓ {p.nombre}</strong>
                          <span className="suave"> — {p.descripcion}</span>
                        </p>
                      ))}
                      {aUnPaso.map((p) => (
                        <p key={p.id} className="suave pequeno" style={{ margin: "4px 0" }}>
                          {p.nombre} — falta marcar una columna como {rolesFaltantes(p, roles).map((r) => etiquetaRol[r]).join(" o ")}.
                        </p>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {ed.incluir && g.muestra.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <h3 style={{ fontSize: 16, marginBottom: 10 }}>Así se ve lo que se va a cargar</h3>
              <div className="tabla-envoltura" style={{ maxHeight: 260 }}>
                <table>
                  <thead>
                    <tr>
                      {ed.columnas.map((c) => <th key={c.key}>{c.label || c.key}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {g.muestra.map((fila, i) => (
                      <tr key={i}>
                        {ed.columnas.map((c) => {
                          const v = fila[c.key];
                          const texto = v && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : String(v ?? "");
                          return <td key={c.key}>{texto}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {g.filasCount > g.muestra.length && (
                <p className="suave pequeno" style={{ marginTop: 8 }}>
                  Mostrando {g.muestra.length} de {g.filasCount} filas.
                </p>
              )}
            </div>
          )}

          <div className="centrado" style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-primario btn-grande" onClick={onConfirmar} disabled={cargando || !hayIncluidos}>
              {cargando ? "Creando..." : `Crear ${cantidadModulosAcrear} módulo(s)`}
            </button>
          </div>
        </>
      )}

      {resultado && (
        <div className="tarjeta tarjeta-elevada" style={{ maxWidth: 760, marginTop: 20 }}>
          <h2 style={{ fontSize: 22 }}>
            Listo: se {resultado.tablas.length === 1 ? "creó 1 módulo" : `crearon ${resultado.tablas.length} módulos`}
          </h2>
          {resultado.avisos && resultado.avisos.length > 0 && (
            <div style={{ marginTop: 10 }}>
              {resultado.avisos.map((a, i) => <p key={i} className="alerta alerta-aviso">{a}</p>)}
            </div>
          )}
          <p className="suave pequeno" style={{ marginTop: 10 }}>
            Esto incluye las tablas que el sistema arma solo para Clientes/Categorías cuando hacen falta, no solo las
            que configuraste arriba -- revísalas antes de seguir.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 14 }}>
            {resultado.tablas.map((t) => {
              const m = muestras[t.datasetId];
              return (
                <div key={t.datasetId} className="tarjeta tarjeta-tabla">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                    <h3 style={{ margin: 0 }}>{t.nombre}</h3>
                    <Link href={`/dashboard/${t.datasetId}`} className="pequeno">Abrir módulo →</Link>
                  </div>
                  <p className="suave pequeno" style={{ margin: "4px 0 10px" }}>
                    {t.filasImportadas} filas{t.hojas.length > 0 ? `, de: ${t.hojas.join(", ")}` : " (tabla creada automáticamente)"}
                  </p>
                  {m && m.filas.length > 0 && (
                    <div className="tabla-envoltura" style={{ maxHeight: 220 }}>
                      <table>
                        <thead>
                          <tr>{m.columnas.map((c) => <th key={c.key}>{c.label || c.key}</th>)}</tr>
                        </thead>
                        <tbody>
                          {m.filas.map((f, i) => (
                            <tr key={i}>{m.columnas.map((c) => <td key={c.key}>{String(f[c.key] ?? "")}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {error && <p className="alerta alerta-error" role="alert" style={{ marginTop: 14 }}>{error}</p>}

          <div className="centrado" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-fantasma" onClick={deshacerTodo} disabled={deshaciendo}>
              {deshaciendo ? "Deshaciendo..." : "No quedó bien -- deshacer todo y volver a revisar"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
