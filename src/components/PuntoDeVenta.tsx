"use client";

import { useEffect, useMemo, useState } from "react";
import type { Columna } from "@/lib/excel-parser";
import { formatearMonto } from "@/lib/moneda";
import { parsearReceta } from "@/lib/stock";
import { esRolProducto } from "@/lib/roles";

interface LineaCarrito {
  id: string;
  producto: string;
  cantidad: number;
  precioUnitario: number;
  // Nota de texto libre de ESTA línea (ej. "sin cebolla") -- no es una columna
  // nueva en la base: se concatena al nombre del producto recién al cobrar
  // (ver cobrar()), así no hace falta tocar el schema de Ventas para esto.
  nota?: string;
  // Receta de insumos ("Insumo:cantidad, ...") confirmada/editada para ESTA
  // línea puntual (cualquier producto con composición cargada pasa por la
  // ventana de confirmación, ver más abajo) -- viaja como campo reservado
  // "_insumos_override" al cobrar, y pisa a la receta fija del ítem solo
  // para esta venta.
  insumosOverride?: string;
  // Fecha de vencimiento de ESTA línea (ej. cuándo vence una membresía
  // vendida hoy) -- solo se ofrece si el módulo de Ventas tiene esa columna
  // (ver cFechaVencimiento más abajo). Opcional: una venta sin fecha elegida
  // simplemente no la llena, igual que hoy.
  fechaVencimiento?: string;
}

interface PreciosProducto { general?: number; mayorista?: number; minorista?: number }

// Sin mesas activado: todo va a esta única "mesa" invisible -- el POS se
// comporta exactamente igual que antes (un carrito, un cliente). Con mesas
// activado, cada una tiene su propio carrito/cliente, para un mozo que toma
// pedidos de varias mesas a la vez sin perder lo que ya cargó en las demás.
const MESA_UNICA = "__unica__";

// Punto de Venta: grilla táctil de productos (tocar para sumar al carrito) en
// vez del formulario de "Agregar registro" -- pensado para vender parado, no
// sentado llenando campos. Cada "cobrar" dispara un POST normal a
// /api/records/[ventasDatasetId] por línea del carrito, el mismo endpoint que
// ya usa el formulario manual -- así las Reglas/Recetas (ajuste de Stock,
// avisos, etc.) se disparan exactamente igual, sin reimplementar nada de eso.

export default function PuntoDeVenta() {
  const [modulosVentas, setModulosVentas] = useState<{ id: string; nombre: string }[] | null>(null);
  const [ventasDatasetId, setVentasDatasetId] = useState("");
  const [columnas, setColumnas] = useState<Columna[]>([]);
  const [incluyeIgv, setIncluyeIgv] = useState(false);
  // "Usar mesas" solo se ofrece si el negocio lo activó (desde "Editar módulo
  // y campos" en este mismo módulo, o respondiendo que sí en el onboarding) --
  // la mayoría de negocios (bodega, tienda, delivery) no atiende mesas, así
  // que el control "⚙️ Configurar mesas" ni se muestra por default más abajo.
  const [usaMesasHabilitada, setUsaMesasHabilitada] = useState(false);
  // Comanda/Pre-cuenta (ver más abajo) solo tienen sentido para un restaurante
  // de verdad, no para cualquier negocio con mesas (peluquería, spa, cancha) --
  // se deriva de si la empresa tiene un módulo "Menú" (plantilla "menu", ver
  // plantillaMenu en plantillasModulo.ts), nunca de un flag nuevo: ya es la
  // señal estructural que distingue "vendo comida" del resto de negocios con
  // mesas en paralelo.
  const [esRestaurante, setEsRestaurante] = useState(false);
  const [productos, setProductos] = useState<string[]>([]);
  const [precios, setPrecios] = useState<Record<string, PreciosProducto>>({});
  // Vacío = el Stock enlazado no tiene columna "cantidad" (o no es un Stock de
  // verdad) -- en ese caso nunca se desactiva nada, igual que antes.
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  // Solo trae una entrada por producto que SÍ tiene una receta de insumos
  // cargada (Menú/servicio enlazado a Stock de insumos, ver /valores) --
  // true = alcanza el Stock real para esos insumos, false = no alcanza.
  // Un producto ausente de este mapa no tiene receta (no requiere insumos).
  const [insumosOk, setInsumosOk] = useState<Record<string, boolean>>({});
  // Receta ("Insumo:cantidad, ...") de cada producto con composición cargada
  // (mismo universo que insumosOk) -- se usa para prellenar la ventana de
  // confirmación de insumos, ver confirmando abajo.
  const [recetas, setRecetas] = useState<Record<string, string>>({});
  // Stock REAL disponible de cada insumo (nombre -> cantidad), tal cual estaba
  // al cargar el módulo -- se usa para validar en vivo la ventana de abajo:
  // sin esto, el vendedor podía escribir cualquier cantidad sin relación con
  // lo que de verdad hay (la contradicción con el bloqueo automático de
  // arriba, insumosOk). Ausente del mapa = insumo sin Stock real configurado,
  // no se valida (mismo criterio "mejor esfuerzo" que insumosOk).
  const [cantidadesInsumos, setCantidadesInsumos] = useState<Record<string, number>>({});
  // Ventana de confirmación abierta -- null = cerrada. Se abre SIEMPRE que el
  // producto agregado tenga una receta de insumos cargada (sin depender de
  // ningún toggle por módulo, ver agregarAlCarrito más abajo): un plato de
  // cocina con receta estándar simplemente confirma los valores tal cual
  // vienen; un trabajo de taller, donde la cantidad real varía de un trabajo
  // a otro, los edita antes de confirmar. Un producto SIN receta cargada
  // (no requiere insumos) nunca abre esta ventana.
  const [confirmando, setConfirmando] = useState<{ producto: string; items: { nombre: string; cantidad: number }[] } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [usarMesas, setUsarMesas] = useState(false);
  // Qué palabra usar para una sesión en paralelo -- "Mesa" sirve para
  // restaurantes/bares, pero el mismo mecanismo (carrito propio, mozo
  // asignado, separar cuenta) sirve igual para una peluquería ("Silla"),
  // un spa ("Cabina") o una cancha/mesa de billar ("Cancha"). Solo cambia
  // el texto que se muestra y con el que se nombra cada una.
  const [prefijoMesa, setPrefijoMesa] = useState("Mesa");
  const [mesas, setMesas] = useState<string[]>([MESA_UNICA]);
  const [mesaActual, setMesaActual] = useState(MESA_UNICA);
  const [carritoPorMesa, setCarritoPorMesa] = useState<Record<string, LineaCarrito[]>>({});
  const [clientePorMesa, setClientePorMesa] = useState<Record<string, string>>({});
  // Mesas persistentes (migración 46, /api/mesas): id real en el servidor por
  // nombre de mesa -- sin id (falló la migración, o es MESA_UNICA) todo sigue
  // funcionando solo en memoria como antes, "mejor esfuerzo". mozoPorMesa es
  // quién la abrió (apertura de mesa = mozo asignado), solo informativo.
  const [mesaIdPorNombre, setMesaIdPorNombre] = useState<Record<string, string>>({});
  const [mozoPorMesa, setMozoPorMesa] = useState<Record<string, string>>({});
  // Separación de cuentas: elegir un subconjunto de líneas y cobrarlas aparte,
  // dejando el resto del carrito abierto (ver botón "Cobrar seleccionadas").
  const [modoDividir, setModoDividir] = useState(false);
  const [lineasSeleccionadas, setLineasSeleccionadas] = useState<Set<string>>(new Set());
  // Tipo de comprobante -- "nota_venta" (default, comportamiento de siempre:
  // nunca llama a SUNAT) vs. Boleta/Factura (real, vía FactPro, ver
  // /api/facturacion-electronica/emitir). Nunca se guarda como columna del
  // módulo: viaja como campo reservado "_comprobante_tipo" del registro, igual
  // que "sustento" o "_excluido_reportes" en otras partes del proyecto.
  const [tipoComprobante, setTipoComprobante] = useState<"nota_venta" | "boleta" | "factura">("nota_venta");
  const [clienteDocNumero, setClienteDocNumero] = useState("");
  const [clienteDocNombre, setClienteDocNombre] = useState("");
  const [emitiendoComprobante, setEmitiendoComprobante] = useState(false);
  // Delivery: clasificación de la venta, independiente del tipo de comprobante
  // -- solo pide la dirección y lo marca, sin agregar ningún cargo automático.
  const [esDelivery, setEsDelivery] = useState(false);
  const [deliveryDireccion, setDeliveryDireccion] = useState("");
  const [cobrando, setCobrando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  // Ambientes: agrupa visualmente las mesas (Salón, Terraza, Barra...) -- solo
  // organiza, no es una entidad en la base, se pierde igual que las mesas al
  // cambiar de módulo o recargar.
  const [ambientes, setAmbientes] = useState<string[]>(["General"]);
  const [ambienteActual, setAmbienteActual] = useState("General");
  const [ambientePorMesa, setAmbientePorMesa] = useState<Record<string, string>>({});
  const [dividirEntre, setDividirEntre] = useState(1);
  // null = botón "+ Nuevo ambiente" normal; string = mostrando el input para
  // escribir el nombre (window.prompt() no es confiable en varios navegadores
  // móviles, así que esto va inline en vez de un prompt del navegador).
  const [nuevoAmbiente, setNuevoAmbiente] = useState<string | null>(null);
  // Lista de precios a usar para los PRÓXIMOS productos que se agreguen al
  // carrito (no reprecia lo que ya está adentro -- cambiarla a mitad de venta
  // es un caso raro, simple y predecible: afecta solo de acá en adelante).
  const [listaPrecio, setListaPrecio] = useState<keyof PreciosProducto>("general");
  // Descuento global del pedido (no por línea) -- "%" sobre el total bruto, o
  // "monto" en soles fijos. Se reparte proporcionalmente sobre cada línea
  // recién al cobrar (ver cobrar()), así el Monto que queda en Ventas/Reportes
  // es el que de verdad se cobró, no el de lista.
  const [descuentoTipo, setDescuentoTipo] = useState<"%" | "monto">("%");
  const [descuentoValor, setDescuentoValor] = useState(0);
  // Sustento obligatorio para poder cobrar CON descuento (auditoría de por
  // qué se bajó el precio) -- viaja como `sustento` top-level del registro,
  // mismo campo que ya existe para adjuntar respaldo a cualquier fila (ver
  // DynamicTable), ahora también seteable desde la creación misma.
  const [descuentoSustento, setDescuentoSustento] = useState("");
  // id de la línea cuyo input de nota está abierto (null = ninguna).
  const [notaAbierta, setNotaAbierta] = useState<string | null>(null);
  const [vencimientoAbierto, setVencimientoAbierto] = useState<string | null>(null);
  const [extraAbierto, setExtraAbierto] = useState(false);
  const [extraNombre, setExtraNombre] = useState("");
  const [extraPrecio, setExtraPrecio] = useState("");
  // Unir mesas: la mesa ORIGEN queda marcada "unida" a la mesa DESTINO (no se
  // borra, para poder deshacerlo) -- tocarla salta directo al carrito de la
  // destino. Mover: simplemente traslada el carrito/cliente a otra mesa VACÍA
  // y deja la original libre, sin dejar ningún vínculo.
  const [mesasUnidas, setMesasUnidas] = useState<Record<string, string>>({});
  const [accionMesas, setAccionMesas] = useState<"unir" | "mover" | null>(null);
  const [mesaDestino, setMesaDestino] = useState("");
  // Comanda (para cocina, sin precios) / Pre-cuenta (para el cliente, con
  // precios) -- mismo mecanismo que "Exportar a PDF" en Reportes: imprimir
  // de verdad con window.print(), solo que acá el ticket que se imprime es
  // un nodo aparte que normalmente está oculto (ver .ticket-comanda en
  // globals.css) y el resto de la pantalla se marca "no-imprimir".
  const [ticketActivo, setTicketActivo] = useState<"comanda" | "precuenta" | null>(null);

  useEffect(() => {
    fetch("/api/datasets?tipo=ventas")
      .then((res) => res.json())
      .then((body) => {
        const lista = (body.datasets ?? []) as { id: string; nombre: string }[];
        setModulosVentas(lista);
        if (lista.length === 1) setVentasDatasetId(lista[0].id);
      })
      .catch(() => setModulosVentas([]));
  }, []);

  useEffect(() => {
    if (!ventasDatasetId) return;
    setCargando(true);
    setError("");
    setCarritoPorMesa({});
    setClientePorMesa({});
    setMesas([MESA_UNICA]);
    setMesaActual(MESA_UNICA);
    setUsarMesas(false);
    setUsaMesasHabilitada(false);
    setAmbientes(["General"]);
    setAmbienteActual("General");
    setAmbientePorMesa({});
    setDividirEntre(1);
    setNuevoAmbiente(null);
    setListaPrecio("general");
    setDescuentoTipo("%");
    setDescuentoValor(0);
    setDescuentoSustento("");
    setNotaAbierta(null);
    setExtraAbierto(false);
    setExtraNombre("");
    setExtraPrecio("");
    setMesasUnidas({});
    setAccionMesas(null);
    setMesaDestino("");
    setMesaIdPorNombre({});
    setMozoPorMesa({});
    setModoDividir(false);
    setLineasSeleccionadas(new Set());
    setTipoComprobante("nota_venta");
    setClienteDocNumero("");
    setClienteDocNombre("");
    setEsDelivery(false);
    setDeliveryDireccion("");
    (async () => {
      // Mismo truco que la Papelera: pedir 1 registro trae igual `dataset.columnas` completo.
      const res = await fetch(`/api/records/${ventasDatasetId}?limite=1`);
      const body = await res.json();
      if (!res.ok) { setError(body.error ?? "No se pudo cargar el módulo"); setCargando(false); return; }
      const cols = (body.dataset?.columnas ?? []) as Columna[];
      setColumnas(cols);
      setIncluyeIgv(!!body.dataset?.incluye_igv);
      setUsaMesasHabilitada(!!body.dataset?.usa_mesas);
      setEsRestaurante((body.otras ?? []).some((d: { plantilla?: string | null }) => d.plantilla === "menu"));

      const cProducto = cols.find((c) => esRolProducto(c.rol) && c.enlace);
      if (!cProducto?.enlace) {
        setError("Este módulo de Ventas no tiene el Producto enlazado a un Stock -- enlázalo desde \"Editar tabla y campos\" para usar el Punto de Venta.");
        setProductos([]);
        setCargando(false);
        return;
      }
      const resValores = await fetch(`/api/records/${cProducto.enlace.datasetId}/valores?columna=${cProducto.enlace.columnaKey}`);
      const bodyValores = await resValores.json();
      setProductos(bodyValores.valores ?? []);
      setPrecios(bodyValores.precios ?? {});
      setCantidades(bodyValores.cantidades ?? {});
      setInsumosOk(bodyValores.insumosOk ?? {});
      setRecetas(bodyValores.recetas ?? {});
      setCantidadesInsumos(bodyValores.cantidadesInsumos ?? {});
      setCargando(false);
    })();
  }, [ventasDatasetId]);

  // Trae las mesas ya abiertas en el servidor para este módulo -- "mejor
  // esfuerzo": si falla (ej. falta correr la migración 46) simplemente se
  // sigue solo en memoria, como funcionaba antes de persistir mesas.
  useEffect(() => {
    if (!usarMesas || !ventasDatasetId) return;
    (async () => {
      const res = await fetch(`/api/mesas?datasetId=${ventasDatasetId}`);
      if (!res.ok) return;
      const body = await res.json().catch(() => ({}));
      const filas = (body.mesas ?? []) as {
        id: string; nombre: string; ambiente: string; cliente: string | null; carrito: LineaCarrito[]; mozo_email: string | null;
      }[];
      if (filas.length === 0) return;
      setMesas((m) => Array.from(new Set([...m, ...filas.map((f) => f.nombre)])));
      setMesaIdPorNombre((ids) => ({ ...ids, ...Object.fromEntries(filas.map((f) => [f.nombre, f.id])) }));
      setMozoPorMesa((mz) => ({ ...mz, ...Object.fromEntries(filas.filter((f) => f.mozo_email).map((f) => [f.nombre, f.mozo_email as string])) }));
      setCarritoPorMesa((c) => ({ ...c, ...Object.fromEntries(filas.map((f) => [f.nombre, f.carrito ?? []])) }));
      setClientePorMesa((c) => ({ ...c, ...Object.fromEntries(filas.filter((f) => f.cliente).map((f) => [f.nombre, f.cliente as string])) }));
      setAmbientePorMesa((a) => ({ ...a, ...Object.fromEntries(filas.map((f) => [f.nombre, f.ambiente])) }));
      setAmbientes((amb) => Array.from(new Set([...amb, ...filas.map((f) => f.ambiente)])));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usarMesas, ventasDatasetId]);

  const cMonto = useMemo(() => columnas.find((c) => c.rol === "monto"), [columnas]);
  const cProductoCol = useMemo(() => columnas.find((c) => esRolProducto(c.rol)), [columnas]);
  const cCliente = useMemo(() => columnas.find((c) => c.rol === "cliente"), [columnas]);
  const cCantidad = useMemo(() => columnas.find((c) => c.rol === "cantidad"), [columnas]);
  // Un Estado (Pendiente/En proceso/Entregado...) es la señal de que este
  // módulo es de SERVICIOS (consulta, corte, reserva, alquiler...) y no de
  // retail real -- el Stock que se le crea solo registra el NOMBRE del
  // servicio con 0 unidades fijas, nunca inventario de verdad, así que acá
  // "sin stock" no debe bloquear la venta. Un negocio de retail real (sin
  // Estado) SÍ debe seguir bloqueado en 0: vender algo que no tiene es un
  // error real, no un falso positivo.
  const esServicios = useMemo(() => columnas.some((c) => c.rol === "estado"), [columnas]);
  const cFecha = useMemo(() => columnas.find((c) => c.rol === "fecha" && c.tipo === "fecha"), [columnas]);
  // Ventas de servicios (membresías, matrículas...) suelen necesitar hasta
  // cuándo vale lo que se acaba de vender -- se ofrece un campo opcional por
  // línea en el carrito (ver más abajo) solo si el módulo ya tiene esta
  // columna, nunca inventada.
  const cFechaVencimiento = useMemo(() => columnas.find((c) => c.rol === "fecha_vencimiento"), [columnas]);
  // Entradas de HOY del mismo módulo de Ventas (ventas futuras/planificadas
  // ya cargadas a mano desde su propio calendario -- ver CalendarioAgenda) --
  // reusa /api/calendario (el mismo que usa la página /dashboard/calendario),
  // no hace falta un endpoint nuevo.
  const [agendaHoy, setAgendaHoy] = useState<{ hora: string | null; producto: string | null; cliente: string | null }[]>([]);
  useEffect(() => {
    if (!ventasDatasetId || !cFecha) { setAgendaHoy([]); return; }
    const hoy = new Date();
    const mes = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
    fetch(`/api/calendario?datasetId=${ventasDatasetId}&mes=${mes}`)
      .then((r) => r.json())
      .then((body) => setAgendaHoy(body.dias?.[String(hoy.getDate())] ?? []))
      .catch(() => setAgendaHoy([]));
  }, [ventasDatasetId, cFecha]);
  // Mismo campo que arma el tablero de "Pedidos y estados" (VentanillaAtencion) --
  // una venta con delivery nace ahí mismo, nunca "sin estado": arranca en el
  // primer paso real (Pendiente) en vez de quedar afuera de las 4 columnas.
  const cEstado = useMemo(() => columnas.find((c) => c.rol === "estado" && (c.opcionesFijas?.length ?? 0) > 0), [columnas]);

  function precioDe(producto: string): number {
    const p = precios[producto];
    return p?.[listaPrecio] ?? p?.general ?? p?.mayorista ?? p?.minorista ?? 0;
  }

  const carrito = carritoPorMesa[mesaActual] ?? [];
  const cliente = clientePorMesa[mesaActual] ?? (usarMesas && mesaActual !== MESA_UNICA ? mesaActual : "Cliente mostrador");

  // Mejor esfuerzo: si la mesa no tiene id (no se pudo persistir, o es
  // MESA_UNICA) no hay nada que sincronizar -- el carrito sigue funcionando
  // normal, solo en memoria, igual que antes de esta función existir.
  function sincronizarMesa(nombre: string, cambios: { carrito?: LineaCarrito[]; cliente?: string }) {
    const id = mesaIdPorNombre[nombre];
    if (!id) return;
    fetch(`/api/mesas/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cambios),
    }).catch(() => {});
  }

  function setCliente(valor: string) {
    setClientePorMesa((cs) => ({ ...cs, [mesaActual]: valor }));
    sincronizarMesa(mesaActual, { cliente: valor });
  }
  function actualizarCarritoActual(fn: (c: LineaCarrito[]) => LineaCarrito[]) {
    setCarritoPorMesa((cs) => {
      const nuevo = fn(cs[mesaActual] ?? []);
      sincronizarMesa(mesaActual, { carrito: nuevo });
      return { ...cs, [mesaActual]: nuevo };
    });
  }

  // Apertura de mesa: el servidor asigna el mozo (la sesión actual) -- ver
  // POST /api/mesas. Si falla (ej. falta la migración 46), la mesa igual se
  // crea en memoria como antes, solo que sin persistir ni mozo asignado.
  async function agregarMesa() {
    const nombre = `${prefijoMesa} ${mesas.length}`;
    setMesas((m) => [...m, nombre]);
    setAmbientePorMesa((a) => ({ ...a, [nombre]: ambienteActual }));
    setMesaActual(nombre);
    const res = await fetch("/api/mesas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ datasetId: ventasDatasetId, nombre, ambiente: ambienteActual }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.mesa) {
      setMesaIdPorNombre((ids) => ({ ...ids, [nombre]: body.mesa.id }));
      if (body.mesa.mozo_email) setMozoPorMesa((mz) => ({ ...mz, [nombre]: body.mesa.mozo_email }));
    }
  }

  // Junta el carrito de la mesa ACTUAL en el de `destino` y la marca "unida"
  // (no se borra: tocarla después salta directo al carrito de destino, y se
  // puede deshacer -- ver quitarUnion). Pensado para cuando 2 mesas se juntan
  // en el local y conviene cobrar todo junto.
  function unirMesa(destino: string) {
    setCarritoPorMesa((cs) => {
      const combinado = [...(cs[destino] ?? []), ...(cs[mesaActual] ?? [])];
      sincronizarMesa(destino, { carrito: combinado });
      sincronizarMesa(mesaActual, { carrito: [] });
      return { ...cs, [destino]: combinado, [mesaActual]: [] };
    });
    setMesasUnidas((u) => ({ ...u, [mesaActual]: destino }));
    setMesaActual(destino);
    setAccionMesas(null);
    setMesaDestino("");
  }

  function quitarUnion(origen: string) {
    setMesasUnidas((u) => {
      const { [origen]: _quitada, ...resto } = u;
      return resto;
    });
  }

  // Mueve el carrito/cliente de la mesa actual a otra (vacía) y deja la
  // original libre -- para cuando el cliente se cambia de mesa físicamente.
  function moverMesa(destino: string) {
    setCarritoPorMesa((cs) => {
      const movido = cs[mesaActual] ?? [];
      sincronizarMesa(destino, { carrito: movido });
      sincronizarMesa(mesaActual, { carrito: [] });
      return { ...cs, [destino]: movido, [mesaActual]: [] };
    });
    setClientePorMesa((cs) => {
      const movido = cs[mesaActual] ?? "";
      sincronizarMesa(destino, { cliente: movido });
      return { ...cs, [destino]: movido };
    });
    setMesaActual(destino);
    setAccionMesas(null);
    setMesaDestino("");
  }

  function confirmarAmbiente() {
    const nombre = nuevoAmbiente?.trim();
    setNuevoAmbiente(null);
    if (!nombre) return;
    setAmbientes((a) => (a.includes(nombre) ? a : [...a, nombre]));
    setAmbienteActual(nombre);
  }

  // Solo se considera "sin stock" si el producto realmente tiene un número de
  // cantidad registrado (ver cantidades, arriba) y ese número es <= 0 -- un
  // producto sin dato de cantidad (Stock sin esa columna, o dataset que no es
  // Stock) nunca se desactiva.
  function sinStock(producto: string): boolean {
    return (cantidades[producto] ?? Infinity) <= 0;
  }

  // Si el producto tiene una receta de insumos cargada (ver insumosOk,
  // arriba) y esos insumos no alcanzan en el Stock real, bloquea SIEMPRE --
  // sin receta, no hay nada que chequear (nunca bloquea por este motivo).
  function faltanInsumos(producto: string): boolean {
    return insumosOk[producto] === false;
  }

  // Bloqueo real de venta: retail físico real (sin Estado) en 0 sigue
  // bloqueado como siempre -- vender lo que no tenés es un error de negocio.
  // Un servicio SIN insumos (el caso típico) nunca se bloquea por "stock" (el
  // 0 ahí es solo un nombre de Stock auto-creado, nunca inventario real).
  // Un servicio CON insumos cargados sí se bloquea, pero solo si esos
  // insumos de verdad faltan en el Stock real -- si alcanzan, se vende igual.
  function bloqueadoParaVender(producto: string): boolean {
    return (sinStock(producto) && !esServicios) || faltanInsumos(producto);
  }

  // Insumos ya comprometidos por las líneas que YA están en el carrito de la
  // mesa actual (nunca se tocó el Stock real de verdad todavía, eso pasa
  // recién al cobrar) -- sin esto, 2 servicios del mismo tipo agregados antes
  // de cobrar podían "ver" el mismo Stock disponible cada uno por separado y
  // dejar confirmar ambos aunque juntos superen lo que de verdad hay.
  function insumosReservadosPorCarrito(): Record<string, number> {
    const reservado: Record<string, number> = {};
    for (const l of carrito) {
      const receta = l.insumosOverride ?? recetas[l.producto];
      if (!receta) continue;
      for (const i of parsearReceta(receta)) reservado[i.nombre] = (reservado[i.nombre] ?? 0) + i.cantidad * l.cantidad;
    }
    return reservado;
  }

  function agregarAlCarrito(producto: string) {
    if (bloqueadoParaVender(producto)) return;
    // Receta propia: SIEMPRE abre la ventana a confirmar/editar en vez de
    // agregar directo -- ver confirmarInsumosOk() más abajo, que es quien de
    // verdad agrega la línea. Un plato de cocina con receta estándar solo
    // confirma los valores tal cual vienen (un toque extra); un taller los
    // edita antes de confirmar.
    if (recetas[producto]) {
      setConfirmando({ producto, items: parsearReceta(recetas[producto]) });
      return;
    }
    actualizarCarritoActual((c) => {
      // Dedup solo con líneas SIN nota (un toque rápido en la grilla suma
      // cantidad a lo ya cargado) -- una línea con nota propia (ej. "sin
      // cebolla") nunca se mezcla con otra del mismo producto.
      const existente = c.find((l) => l.producto === producto && !l.nota);
      if (existente) return c.map((l) => (l.id === existente.id ? { ...l, cantidad: l.cantidad + 1 } : l));
      return [...c, { id: crypto.randomUUID(), producto, cantidad: 1, precioUnitario: precioDe(producto) }];
    });
  }

  // Confirma (con los insumos tal cual o editados) la ventana abierta por
  // agregarAlCarrito() y agrega la línea -- nunca se dedupe con otra línea del
  // mismo producto (igual que una línea con nota propia: cada confirmación es
  // potencialmente distinta, ej. otro auto con otra falla).
  function confirmarInsumosOk() {
    if (!confirmando) return;
    const receta = confirmando.items.filter((i) => i.cantidad > 0).map((i) => `${i.nombre}:${i.cantidad}`).join(", ");
    actualizarCarritoActual((c) => [
      ...c,
      { id: crypto.randomUUID(), producto: confirmando.producto, cantidad: 1, precioUnitario: precioDe(confirmando.producto), insumosOverride: receta },
    ]);
    setConfirmando(null);
  }

  function cambiarCantidad(id: string, cantidad: number) {
    actualizarCarritoActual((c) => (cantidad <= 0 ? c.filter((l) => l.id !== id) : c.map((l) => (l.id === id ? { ...l, cantidad } : l))));
  }

  function cambiarPrecio(id: string, precioUnitario: number) {
    actualizarCarritoActual((c) => c.map((l) => (l.id === id ? { ...l, precioUnitario } : l)));
  }

  function cambiarNota(id: string, nota: string) {
    actualizarCarritoActual((c) => c.map((l) => (l.id === id ? { ...l, nota } : l)));
  }

  function cambiarVencimiento(id: string, fechaVencimiento: string) {
    actualizarCarritoActual((c) => c.map((l) => (l.id === id ? { ...l, fechaVencimiento } : l)));
  }

  function eliminarLinea(id: string) {
    actualizarCarritoActual((c) => c.filter((l) => l.id !== id));
  }

  // "Adicionales" con precio propio (ej. Huevo +S/2) sin necesidad de un
  // catálogo armado de antemano -- se agregan como una línea más del carrito,
  // igual que cualquier producto, solo que con nombre/precio libres.
  function agregarExtra() {
    const nombre = extraNombre.trim();
    const precio = Number(extraPrecio);
    if (!nombre || !Number.isFinite(precio) || precio < 0) return;
    actualizarCarritoActual((c) => [...c, { id: crypto.randomUUID(), producto: nombre, cantidad: 1, precioUnitario: precio }]);
    setExtraNombre("");
    setExtraPrecio("");
    setExtraAbierto(false);
  }

  const totalBruto = carrito.reduce((s, l) => s + l.cantidad * l.precioUnitario, 0);
  // Factor único aplicado a cada línea al cobrar/mostrar -- nunca negativo ni
  // mayor a 1 (un descuento mayor al total simplemente deja todo en 0, no
  // "regala" de más).
  const factorDescuento =
    totalBruto <= 0
      ? 1
      : descuentoTipo === "%"
      ? Math.max(0, 1 - Math.min(100, descuentoValor) / 100)
      : Math.max(0, (totalBruto - descuentoValor) / totalBruto);
  const total = totalBruto * factorDescuento;
  const descuentoMonto = totalBruto - total;
  // Mismo factor aplicado a cualquier subconjunto de líneas (ver "Cobrar
  // seleccionadas", separación de cuentas) -- el descuento reparte igual
  // haya o no división de cuenta.
  const totalDe = (lineas: LineaCarrito[]) => lineas.reduce((s, l) => s + l.cantidad * l.precioUnitario, 0) * factorDescuento;

  // `subset`: ausente = cobra TODO el carrito (flujo de siempre); presente =
  // "Cobrar seleccionadas" (separación de cuentas), cobra solo esas líneas y
  // deja el resto del carrito abierto en la misma mesa.
  async function cobrar(subset?: LineaCarrito[]) {
    const base = subset ?? carrito;
    if (!cProductoCol || !cMonto || base.length === 0) return;
    if (descuentoMonto > 0 && !descuentoSustento.trim()) {
      setMensaje({ tipo: "error", texto: "Con descuento aplicado, hay que escribir el motivo antes de cobrar." });
      return;
    }
    if (tipoComprobante !== "nota_venta" && (!clienteDocNumero.trim() || !clienteDocNombre.trim())) {
      setMensaje({ tipo: "error", texto: "Boleta/Factura necesitan el documento y el nombre del cliente." });
      return;
    }
    if (esDelivery && !deliveryDireccion.trim()) {
      setMensaje({ tipo: "error", texto: "Delivery necesita la dirección de entrega." });
      return;
    }

    // Boleta/Factura: UN solo comprobante real ante SUNAT para todo el lote
    // (nunca uno por línea) -- se emite ANTES de guardar nada en Ventas, así
    // los registros quedan tageados con el serie/número real. Si falla, se
    // aborta todo el cobro (el cajero puede reintentar, o pasar a "Nota de
    // venta" si de verdad no hace falta el comprobante).
    let comprobanteSerie: string | null = null;
    let comprobanteNumero: number | string | null = null;
    if (tipoComprobante !== "nota_venta") {
      setEmitiendoComprobante(true);
      setMensaje(null);
      const resEmitir = await fetch("/api/facturacion-electronica/emitir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: tipoComprobante,
          cliente: { numeroDocumento: clienteDocNumero.trim(), denominacion: clienteDocNombre.trim() },
          items: base.map((l) => ({
            descripcion: l.nota ? `${l.producto} (${l.nota})` : l.producto,
            cantidad: l.cantidad,
            precio: l.precioUnitario * factorDescuento,
          })),
          incluyeTax: incluyeIgv,
        }),
      });
      const bodyEmitir = await resEmitir.json().catch(() => ({}));
      setEmitiendoComprobante(false);
      if (!resEmitir.ok) {
        setMensaje({ tipo: "error", texto: `No se pudo emitir el comprobante: ${bodyEmitir.error ?? "error desconocido"}.` });
        return;
      }
      comprobanteSerie = bodyEmitir.serie ?? null;
      comprobanteNumero = bodyEmitir.numero ?? null;
    }

    setCobrando(true);
    setMensaje(null);
    const cantidadInicial = base.length;
    // Una línea = un POST, secuencial (no en paralelo): así una línea que
    // falla deja el resto del lote intacto para reintentar, en vez de
    // arriesgarse a registrar algunas sí y otras no en cualquier orden.
    const pendientes = [...base];
    while (pendientes.length > 0) {
      const linea = pendientes[0];
      const datos: Record<string, unknown> = {
        [cProductoCol.key]: linea.nota ? `${linea.producto} (${linea.nota})` : linea.producto,
        [cMonto.key]: linea.cantidad * linea.precioUnitario * factorDescuento,
      };
      if (cCliente) datos[cCliente.key] = cliente.trim() || "Cliente mostrador";
      if (cCantidad) datos[cCantidad.key] = linea.cantidad;
      if (cFecha) datos[cFecha.key] = new Date().toISOString();
      if (cFechaVencimiento && linea.fechaVencimiento) datos[cFechaVencimiento.key] = linea.fechaVencimiento;
      if (descuentoMonto > 0) datos.sustento = `Descuento: ${descuentoSustento.trim()}`;
      if (linea.insumosOverride !== undefined) datos._insumos_override = linea.insumosOverride;
      // Campos reservados (nunca una columna real del módulo, ver
      // enlaces.ts/empiezaConPrefijoReservado): documento/delivery de esta venta.
      datos._comprobante_tipo = tipoComprobante;
      if (comprobanteSerie) datos._comprobante_serie = comprobanteSerie;
      if (comprobanteNumero !== null) datos._comprobante_numero = comprobanteNumero;
      if (tipoComprobante !== "nota_venta") {
        datos._comprobante_cliente_doc = clienteDocNumero.trim();
        datos._comprobante_cliente_nombre = clienteDocNombre.trim();
      }
      // El Estado inicial se llena siempre que el módulo tenga esa columna
      // (lista cerrada), no solo en delivery -- antes solo se llenaba si
      // esDelivery, así que una Membresía/Alquiler vendida por acá quedaba
      // con Estado vacío y nunca aparecía en "Pedidos y estados" (bug real
      // reportado: "Activa (0)" se quedaba en 0 aunque sí se vendieran).
      if (cEstado) datos[cEstado.key] = cEstado.opcionesFijas?.includes("Pendiente") ? "Pendiente" : cEstado.opcionesFijas?.[0];
      if (esDelivery) {
        datos._es_delivery = true;
        datos._delivery_direccion = deliveryDireccion.trim();
      }

      const res = await fetch(`/api/records/${ventasDatasetId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setCobrando(false);
        // Lo ya cobrado de este lote (si algo falló a mitad de camino) sí sale
        // del carrito; el resto (lo que falló + lo que ni se intentó) se queda.
        const yaCobradas = new Set(base.filter((l) => !pendientes.includes(l)).map((l) => l.id));
        if (yaCobradas.size > 0) actualizarCarritoActual((c) => c.filter((l) => !yaCobradas.has(l.id)));
        setMensaje({ tipo: "error", texto: `Falló "${linea.producto}": ${body.error ?? "error desconocido"}. El resto sigue en el carrito para reintentar.` });
        return;
      }
      pendientes.shift();
    }
    setCobrando(false);
    setMensaje({ tipo: "ok", texto: `Venta registrada: ${cantidadInicial} producto(s), total ${formatearMonto(totalDe(base), "PEN")}.` });
    const idsBase = new Set(base.map((l) => l.id));
    const quedan = carrito.filter((l) => !idsBase.has(l.id));
    actualizarCarritoActual(() => quedan);
    setLineasSeleccionadas(new Set());
    if (quedan.length === 0) {
      setDescuentoValor(0);
      setDescuentoSustento("");
      setModoDividir(false);
      // Mesa cobrada del todo: se cierra (se borra la fila -- el histórico
      // real de la venta ya quedó en Ventas, acá no hace falta guardarlo).
      const id = mesaIdPorNombre[mesaActual];
      if (id) fetch(`/api/mesas/${id}`, { method: "DELETE" }).catch(() => {});
    }
  }

  useEffect(() => {
    if (!ticketActivo) return;
    const t = setTimeout(() => window.print(), 50);
    const volver = () => setTicketActivo(null);
    window.addEventListener("afterprint", volver);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", volver); };
  }, [ticketActivo]);

  if (modulosVentas === null) return <p className="suave">Cargando...</p>;

  if (modulosVentas.length === 0) {
    return (
      <div className="tarjeta vacio">
        <h2 style={{ fontSize: 22 }}>No hay ningún módulo de Ventas todavía</h2>
        <p className="suave">Crea uno desde Inicio para poder usar el Punto de Venta.</p>
      </div>
    );
  }

  return (
    <>
      <div className="panel-cabecera no-imprimir">
        <div>
          <h1>Punto de Venta</h1>
          <p className="suave">Tocá un producto para sumarlo, ajustá cantidad o precio si hace falta, y cobrá.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {modulosVentas.length > 1 && (
            <select value={ventasDatasetId} onChange={(e) => setVentasDatasetId(e.target.value)}>
              <option value="" disabled>Elige un módulo de Ventas...</option>
              {modulosVentas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </select>
          )}
          <label className="pequeno" style={{ display: "flex", alignItems: "center", gap: 4 }}>
            Lista de precios
            <select value={listaPrecio} onChange={(e) => setListaPrecio(e.target.value as keyof PreciosProducto)}>
              <option value="general">General</option>
              <option value="mayorista">Mayorista</option>
              <option value="minorista">Minorista</option>
            </select>
          </label>
        </div>
      </div>

      {cFecha && (
        <details className="tarjeta plegable no-imprimir" style={{ marginBottom: 14 }} open={agendaHoy.length > 0}>
          <summary>📅 Hoy ({agendaHoy.length})</summary>
          <div className="plegable-cuerpo" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {agendaHoy.length === 0 ? (
              <p className="suave pequeno" style={{ margin: 0 }}>
                Nada agendado para hoy. <a href={`/dashboard/${ventasDatasetId}`}>Agenda algo desde el calendario de este módulo</a>.
              </p>
            ) : (
              agendaHoy.map((e, i) => (
                <div key={i} style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
                  {e.hora && <span style={{ fontWeight: 700, minWidth: 48 }}>{e.hora}</span>}
                  <span>{e.producto ?? "(sin producto)"}{e.cliente && <span className="suave"> — {e.cliente}</span>}</span>
                </div>
              ))
            )}
          </div>
        </details>
      )}

      {/* Lo que casi no cambia en el día (si se usan mesas y cómo llamarlas)
          vivía mezclado con lo operativo de arriba -- ahora es un plegable
          aparte, cerrado por defecto, para que el encabezado no se sienta
          saturado de controles que se tocan una vez y listo.
          Y ni siquiera se ofrece si el negocio no activó "Usar mesas" en
          "Editar módulo y campos" -- la mayoría (bodega, tienda, delivery)
          no atiende mesas y no debería ver esta opción por default. */}
      {usaMesasHabilitada && (
      <details className="tarjeta plegable no-imprimir" style={{ marginBottom: 14 }}>
        <summary>⚙️ Configurar mesas</summary>
        <div className="plegable-cuerpo" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <label className="pequeno" style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="checkbox"
              checked={usarMesas}
              onChange={(e) => {
                setUsarMesas(e.target.checked);
                setMesaActual(MESA_UNICA);
              }}
            />
            Usar mesas
          </label>
          {usarMesas && (
            <select value={prefijoMesa} onChange={(e) => setPrefijoMesa(e.target.value)} aria-label="Cómo llamar a cada sesión en paralelo">
              <option value="Mesa">Mesa</option>
              <option value="Silla">Silla</option>
              <option value="Cabina">Cabina</option>
              <option value="Cancha">Cancha</option>
            </select>
          )}
        </div>
      </details>
      )}

      {usarMesas && (
        <div className="no-imprimir" style={{ marginBottom: 14 }}>
          {ambientes.map((amb) => (
            <div key={amb} style={{ marginBottom: 8 }}>
              <p className="suave pequeno" style={{ margin: "0 0 4px" }}>{amb}</p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {mesas.filter((m) => m !== MESA_UNICA && (ambientePorMesa[m] ?? "General") === amb).map((m) => {
                  const ocupada = (carritoPorMesa[m]?.length ?? 0) > 0;
                  const unidaA = mesasUnidas[m];
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMesaActual(unidaA ?? m)}
                      className={`btn ${(unidaA ?? m) === mesaActual ? "btn-primario" : "btn-secundario"}`}
                      style={{ position: "relative", background: unidaA ? "var(--dorado-200, #e8c547)" : undefined }}
                      title={unidaA ? `Unida a ${unidaA}` : undefined}
                    >
                      {m}{unidaA ? ` → ${unidaA}` : ""}
                      {ocupada && m !== mesaActual && !unidaA && <span style={{ marginLeft: 6 }}>●</span>}
                      {mozoPorMesa[m] && (
                        <>
                          <br />
                          <span style={{ fontSize: 10, opacity: 0.8, fontWeight: 400 }}>{mozoPorMesa[m]}</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {ambientes.length > 1 && (
              <select value={ambienteActual} onChange={(e) => setAmbienteActual(e.target.value)}>
                {ambientes.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            )}
            <button type="button" className="btn btn-fantasma" onClick={agregarMesa}>+ Nueva {prefijoMesa.toLowerCase()} ({ambienteActual})</button>
            {nuevoAmbiente === null ? (
              <button type="button" className="btn btn-fantasma" onClick={() => setNuevoAmbiente("")}>+ Nuevo ambiente</button>
            ) : (
              <>
                <input
                  autoFocus
                  value={nuevoAmbiente}
                  onChange={(e) => setNuevoAmbiente(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && confirmarAmbiente()}
                  placeholder="Ej. Salón, Terraza, Barra"
                  style={{ width: 160 }}
                />
                <button type="button" className="btn btn-primario" onClick={confirmarAmbiente}>Agregar</button>
                <button type="button" className="btn btn-fantasma" onClick={() => setNuevoAmbiente(null)}>Cancelar</button>
              </>
            )}
          </div>

          {mesaActual !== MESA_UNICA && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
              {/* Las mesas "unidas" saltan directo al carrito de destino al tocarlas
                  (ver el onClick de arriba), así que mesaActual nunca ES el origen --
                  hay que buscar, al revés, qué mesas apuntan a ESTA como destino. */}
              {Object.entries(mesasUnidas).filter(([, destino]) => destino === mesaActual).map(([origen]) => (
                <button key={origen} type="button" className="btn btn-fantasma" onClick={() => quitarUnion(origen)}>
                  Deshacer unión con {origen}
                </button>
              ))}
              {accionMesas === null ? (
                <>
                  <button type="button" className="btn btn-fantasma" onClick={() => setAccionMesas("unir")}>Unir con...</button>
                  <button type="button" className="btn btn-fantasma" onClick={() => setAccionMesas("mover")}>Mover a...</button>
                </>
              ) : (
                <>
                  <select value={mesaDestino} onChange={(e) => setMesaDestino(e.target.value)}>
                    <option value="">
                      {accionMesas === "unir" ? "Elige la mesa destino..." : "Elige la mesa vacía..."}
                    </option>
                    {mesas
                      .filter((m) => m !== MESA_UNICA && m !== mesaActual && (accionMesas === "unir" || (carritoPorMesa[m]?.length ?? 0) === 0))
                      .map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <button
                    type="button"
                    className="btn btn-primario"
                    disabled={!mesaDestino}
                    onClick={() => (accionMesas === "unir" ? unirMesa(mesaDestino) : moverMesa(mesaDestino))}
                  >
                    Confirmar
                  </button>
                  <button type="button" className="btn btn-fantasma" onClick={() => { setAccionMesas(null); setMesaDestino(""); }}>Cancelar</button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {error && <p className="alerta alerta-error" role="alert">{error}</p>}
      {cargando && <p className="suave">Cargando productos...</p>}

      {!cargando && !error && ventasDatasetId && (
        <div className="no-imprimir" style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "2 1 400px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 10 }}>
            {productos.length === 0 && <p className="suave">El módulo enlazado (Stock, Menú o Servicios) todavía no tiene productos cargados.</p>}
            {productos.map((p) => {
              // 3 casos, en este orden:
              // 1) Servicio sin receta de insumos -- "sin stock" es solo un
              //    aviso (el 0 del Stock auto-creado nunca fue inventario
              //    real), se puede vender igual.
              // 2) Servicio CON receta, insumos alcanzan en el Stock real --
              //    tampoco bloquea.
              // 3) Servicio CON receta, insumos NO alcanzan -- bloquea.
              // Retail real (sin Estado, sin receta): "sin stock" SIGUE
              // bloqueando -- vender algo que no tenés es un error real.
              const sinInsumos = faltanInsumos(p);
              const agotado = sinStock(p) || sinInsumos;
              const bloqueado = bloqueadoParaVender(p);
              const avisoTexto = sinInsumos ? " ⚠ faltan insumos" : agotado ? " ⚠ sin stock" : "";
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => agregarAlCarrito(p)}
                  disabled={bloqueado}
                  title={
                    bloqueado
                      ? sinInsumos
                        ? "No alcanzan los insumos en el Stock real -- repón el Stock para poder venderlo"
                        : "Sin stock -- registra una compra o ajusta el Stock para poder venderlo"
                      : agotado
                        ? "Sin stock registrado -- se puede vender igual"
                        : undefined
                  }
                  style={{
                    background: bloqueado ? "#d8d8d8" : "var(--verde-600)",
                    color: bloqueado ? "#777" : "#fff",
                    border: agotado && !bloqueado ? "2px solid #f0ad4e" : "none",
                    borderRadius: 10,
                    padding: "16px 8px",
                    minHeight: 90,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    cursor: bloqueado ? "not-allowed" : "pointer",
                    fontWeight: 700,
                    textAlign: "left",
                  }}
                >
                  <span style={{ fontSize: 14, lineHeight: 1.25 }}>{p}</span>
                  <span style={{ fontSize: 13, opacity: 0.9 }}>
                    {precioDe(p) > 0 ? formatearMonto(precioDe(p), "PEN") : ""}
                    {avisoTexto}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="tarjeta" style={{ flex: "1 1 280px", position: "sticky", top: 20 }}>
            <h3 style={{ margin: 0 }}>Carrito{usarMesas && mesaActual !== MESA_UNICA ? ` - ${mesaActual}` : ""}</h3>
            <div className="campo" style={{ marginTop: 10 }}>
              <label className="pequeno">Cliente</label>
              <input value={cliente} onChange={(e) => setCliente(e.target.value)} />
            </div>

            <div className="campo" style={{ marginTop: 10, display: "flex", gap: 6, alignItems: "center" }}>
              <label className="pequeno">Comprobante</label>
              <select value={tipoComprobante} onChange={(e) => setTipoComprobante(e.target.value as typeof tipoComprobante)}>
                <option value="nota_venta">Nota de venta</option>
                <option value="boleta">Boleta</option>
                <option value="factura">Factura</option>
              </select>
            </div>

            {tipoComprobante !== "nota_venta" && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                <input
                  value={clienteDocNumero}
                  onChange={(e) => setClienteDocNumero(e.target.value.replace(/\D/g, ""))}
                  placeholder="DNI (8) o RUC (11)"
                  aria-label="Documento del cliente"
                  style={{ width: 120 }}
                />
                <input
                  value={clienteDocNombre}
                  onChange={(e) => setClienteDocNombre(e.target.value)}
                  placeholder="Nombre / Razón social"
                  aria-label="Nombre del cliente para el comprobante"
                  style={{ flex: 1, minWidth: 140 }}
                />
              </div>
            )}

            <div className="campo" style={{ marginTop: 10 }}>
              <label className="pequeno" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={esDelivery} onChange={(e) => setEsDelivery(e.target.checked)} />
                Es delivery
              </label>
              {esDelivery && (
                <input
                  value={deliveryDireccion}
                  onChange={(e) => setDeliveryDireccion(e.target.value)}
                  placeholder="Dirección de entrega"
                  aria-label="Dirección de entrega"
                  style={{ width: "100%", marginTop: 4 }}
                />
              )}
            </div>

            {carrito.length === 0 && <p className="suave pequeno" style={{ marginTop: 14 }}>Todavía no agregaste nada.</p>}

            {carrito.map((l) => (
              <div key={l.id} style={{ borderBottom: "1px solid var(--linea)", padding: "8px 0" }}>
                {/* 4 celdas reales en esta fila (cantidad, precio, total, acciones) --
                    antes el template tenía 5 columnas ("1fr 52px 68px 72px auto") pensadas
                    para 5 celdas, así que el auto-placement de CSS Grid corría cada celda
                    un lugar: Cantidad terminaba en la columna ancha (1fr) y el Total
                    (el monto a pagar de esa línea) quedaba apretado en 68px. */}
                <div style={{ display: "grid", gridTemplateColumns: "64px 92px 1fr auto", gap: 6, alignItems: "center" }}>
                  <span className="pequeno" style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 6 }}>
                    {modoDividir && (
                      <input
                        type="checkbox"
                        checked={lineasSeleccionadas.has(l.id)}
                        onChange={(e) =>
                          setLineasSeleccionadas((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(l.id); else n.delete(l.id);
                            return n;
                          })
                        }
                        aria-label={`Incluir ${l.producto} en la cuenta separada`}
                      />
                    )}
                    {l.producto}{l.nota ? ` (${l.nota})` : ""}
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={l.cantidad}
                    onChange={(e) => cambiarCantidad(l.id, Number(e.target.value) || 0)}
                    style={{ width: "100%" }}
                    aria-label={`Cantidad de ${l.producto}`}
                  />
                  <input
                    type="number"
                    min={0}
                    value={l.precioUnitario}
                    onChange={(e) => cambiarPrecio(l.id, Number(e.target.value) || 0)}
                    style={{ width: "100%" }}
                    aria-label={`Precio de ${l.producto}`}
                  />
                  <strong style={{ textAlign: "right", fontSize: 16 }}>{formatearMonto(l.cantidad * l.precioUnitario, "PEN")}</strong>
                  <div style={{ display: "flex" }}>
                    <button type="button" className="btn btn-fantasma" style={{ padding: "4px 6px" }} title="Nota" onClick={() => setNotaAbierta(notaAbierta === l.id ? null : l.id)}>📝</button>
                    {cFechaVencimiento && (
                      <button
                        type="button"
                        className="btn btn-fantasma"
                        style={{ padding: "4px 6px" }}
                        title="Fecha de vencimiento"
                        onClick={() => setVencimientoAbierto(vencimientoAbierto === l.id ? null : l.id)}
                      >
                        📅
                      </button>
                    )}
                    <button type="button" className="btn btn-fantasma" style={{ padding: "4px 6px" }} title="Quitar" onClick={() => eliminarLinea(l.id)}>🗑️</button>
                  </div>
                </div>
                {notaAbierta === l.id && (
                  <input
                    autoFocus
                    value={l.nota ?? ""}
                    onChange={(e) => cambiarNota(l.id, e.target.value)}
                    placeholder="Ej. sin cebolla, bien cocido..."
                    style={{ width: "100%", marginTop: 4 }}
                    aria-label={`Nota de ${l.producto}`}
                  />
                )}
                {cFechaVencimiento && vencimientoAbierto === l.id && (
                  <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                    <span className="suave pequeno">{cFechaVencimiento.label}:</span>
                    <input
                      autoFocus
                      type="date"
                      value={l.fechaVencimiento ?? ""}
                      onChange={(e) => cambiarVencimiento(l.id, e.target.value)}
                      aria-label={`${cFechaVencimiento.label} de ${l.producto}`}
                    />
                  </label>
                )}
              </div>
            ))}

            {usaMesasHabilitada && carrito.length > 1 && (
              <button
                type="button"
                className="btn btn-fantasma"
                style={{ marginTop: 10 }}
                onClick={() => { setModoDividir((v) => !v); setLineasSeleccionadas(new Set()); }}
              >
                {modoDividir ? "Cancelar separación de cuenta" : "Separar cuenta"}
              </button>
            )}
            {modoDividir && (
              <button
                type="button"
                className="btn btn-secundario"
                style={{ width: "100%", marginTop: 6 }}
                disabled={cobrando || emitiendoComprobante || lineasSeleccionadas.size === 0}
                onClick={() => cobrar(carrito.filter((l) => lineasSeleccionadas.has(l.id)))}
              >
                {emitiendoComprobante ? "Emitiendo comprobante..." : `Cobrar seleccionadas (${lineasSeleccionadas.size}) -- ${formatearMonto(totalDe(carrito.filter((l) => lineasSeleccionadas.has(l.id))), "PEN")}`}
              </button>
            )}

            {carrito.length > 0 && (extraAbierto ? (
              <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                <input value={extraNombre} onChange={(e) => setExtraNombre(e.target.value)} placeholder="Ej. Huevo" style={{ flex: 1, minWidth: 90 }} />
                <input type="number" min={0} value={extraPrecio} onChange={(e) => setExtraPrecio(e.target.value)} placeholder="Precio" style={{ width: 70 }} />
                <button type="button" className="btn btn-primario" onClick={agregarExtra}>Agregar</button>
                <button type="button" className="btn btn-fantasma" onClick={() => { setExtraAbierto(false); setExtraNombre(""); setExtraPrecio(""); }}>Cancelar</button>
              </div>
            ) : (
              <button type="button" className="btn btn-fantasma" style={{ marginTop: 10 }} onClick={() => setExtraAbierto(true)}>+ Agregar extra (ej. adicional con precio propio)</button>
            ))}

            {carrito.length > 0 && (
              <>
                {usaMesasHabilitada && (
                  <div className="campo" style={{ marginTop: 10, display: "flex", gap: 6, alignItems: "center" }}>
                    <label className="pequeno">Dividir entre</label>
                    <input
                      type="number"
                      min={1}
                      value={dividirEntre}
                      onChange={(e) => setDividirEntre(Math.max(1, Number(e.target.value) || 1))}
                      style={{ width: 55 }}
                      aria-label="Dividir cuenta entre"
                    />
                    <span className="pequeno">personas</span>
                  </div>
                )}
                {dividirEntre > 1 && (
                  <p className="suave pequeno" style={{ textAlign: "right", margin: "4px 0 0" }}>
                    {formatearMonto(total / dividirEntre, "PEN")} c/u
                  </p>
                )}

                <div className="campo" style={{ marginTop: 10, display: "flex", gap: 6, alignItems: "center" }}>
                  <label className="pequeno">Descuento</label>
                  <select value={descuentoTipo} onChange={(e) => setDescuentoTipo(e.target.value as "%" | "monto")} style={{ width: 70 }}>
                    <option value="%">%</option>
                    <option value="monto">S/</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={descuentoValor}
                    onChange={(e) => setDescuentoValor(Math.max(0, Number(e.target.value) || 0))}
                    style={{ width: 70 }}
                    aria-label="Valor del descuento"
                  />
                </div>

                {descuentoMonto > 0 && (
                  <>
                    <p className="suave pequeno" style={{ textAlign: "right", margin: "4px 0 0" }}>
                      Subtotal {formatearMonto(totalBruto, "PEN")} - Descuento {formatearMonto(descuentoMonto, "PEN")}
                    </p>
                    <input
                      value={descuentoSustento}
                      onChange={(e) => setDescuentoSustento(e.target.value)}
                      placeholder="Motivo del descuento (obligatorio para cobrar)"
                      aria-label="Motivo del descuento"
                      style={{ width: "100%", marginTop: 6 }}
                    />
                  </>
                )}
                <p style={{ marginTop: 10, fontSize: 18, fontWeight: 700, textAlign: "right" }}>
                  Total: {formatearMonto(total, "PEN")}
                </p>
                {esRestaurante && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" className="btn btn-secundario" style={{ flex: 1 }} onClick={() => setTicketActivo("comanda")}>
                      🖨️ Comanda
                    </button>
                    <button type="button" className="btn btn-secundario" style={{ flex: 1 }} onClick={() => setTicketActivo("precuenta")}>
                      🧾 Pre-cuenta
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primario"
                  style={{ width: "100%", marginTop: 6 }}
                  disabled={cobrando || emitiendoComprobante || (descuentoMonto > 0 && !descuentoSustento.trim())}
                  onClick={() => cobrar()}
                >
                  {emitiendoComprobante ? "Emitiendo comprobante..." : cobrando ? "Cobrando..." : "Cobrar"}
                </button>
              </>
            )}

            {mensaje && (
              <p className={`alerta ${mensaje.tipo === "ok" ? "alerta-ok" : "alerta-error"}`} role="status" style={{ marginTop: 10 }}>
                {mensaje.texto}
              </p>
            )}
          </div>
        </div>
      )}

      <div className={`ticket-comanda ${ticketActivo === "comanda" ? "ticket-activo" : ""}`}>
        <h3>COMANDA{usarMesas && mesaActual !== MESA_UNICA ? ` - ${mesaActual}` : ""}</h3>
        <p>{new Date().toLocaleString("es-PE")}</p>
        <hr />
        {carrito.map((l) => (
          <div key={l.id} className="linea"><span>{l.cantidad}x {l.producto}{l.nota ? ` (${l.nota})` : ""}</span></div>
        ))}
      </div>

      <div className={`ticket-comanda ${ticketActivo === "precuenta" ? "ticket-activo" : ""}`}>
        <h3>PRE-CUENTA{usarMesas && mesaActual !== MESA_UNICA ? ` - ${mesaActual}` : ""}</h3>
        <p>No es un comprobante de pago</p>
        <hr />
        {carrito.map((l) => (
          <div key={l.id} className="linea">
            <span>{l.cantidad}x {l.producto}{l.nota ? ` (${l.nota})` : ""}</span>
            <span>{formatearMonto(l.cantidad * l.precioUnitario, "PEN")}</span>
          </div>
        ))}
        <hr />
        {descuentoMonto > 0 && (
          <>
            <div className="linea"><span>Subtotal</span><span>{formatearMonto(totalBruto, "PEN")}</span></div>
            <div className="linea"><span>Descuento</span><span>-{formatearMonto(descuentoMonto, "PEN")}</span></div>
          </>
        )}
        <div className="linea"><strong>Total</strong><strong>{formatearMonto(total, "PEN")}</strong></div>
        {dividirEntre > 1 && (
          <div className="linea"><span>Entre {dividirEntre} personas</span><span>{formatearMonto(total / dividirEntre, "PEN")} c/u</span></div>
        )}
      </div>

      {confirmando && (
        <div
          className="no-imprimir"
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}
        >
          <div className="tarjeta" style={{ width: "min(420px, 90vw)" }}>
            <h3 style={{ margin: 0 }}>Insumos de &quot;{confirmando.producto}&quot;</h3>
            <p className="suave pequeno">Ajusta las cantidades reales que va a usar esta venta, o déjalas tal cual.</p>
            {confirmando.items.length === 0 && <p className="suave pequeno">Esta receta no tiene insumos cargados.</p>}
            {(() => {
              // Disponible real para ESTE item: lo que hay en el Stock real,
              // menos lo que ya reservaron otras líneas del carrito (ver
              // insumosReservadosPorCarrito) -- undefined = ese insumo no se
              // lleva en ningún Stock real configurado, no se puede validar.
              const reservado = insumosReservadosPorCarrito();
              const disponible = (nombre: string) =>
                nombre in cantidadesInsumos ? cantidadesInsumos[nombre] - (reservado[nombre] ?? 0) : undefined;
              const excedido = confirmando.items.some((it) => {
                const d = disponible(it.nombre);
                return d !== undefined && it.cantidad > d;
              });
              return (
                <>
                  {confirmando.items.map((item, i) => {
                    const d = disponible(item.nombre);
                    const sinAlcanzar = d !== undefined && item.cantidad > d;
                    return (
                      <div key={item.nombre} style={{ marginTop: 8 }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <span className="pequeno" style={{ flex: 1 }}>{item.nombre}</span>
                          <input
                            type="number"
                            min={0}
                            value={item.cantidad}
                            onChange={(e) => {
                              const cantidad = Math.max(0, Number(e.target.value) || 0);
                              setConfirmando((c) => (c ? { ...c, items: c.items.map((it, j) => (j === i ? { ...it, cantidad } : it)) } : c));
                            }}
                            style={{ width: 90, borderColor: sinAlcanzar ? "var(--error)" : undefined }}
                            aria-label={`Cantidad de ${item.nombre}`}
                          />
                        </div>
                        {d !== undefined && (
                          <p className="pequeno suave" style={{ margin: "2px 0 0", color: sinAlcanzar ? "var(--error)" : undefined }}>
                            Disponible: {d}{sinAlcanzar ? " -- no alcanza" : ""}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <button type="button" className="btn btn-primario" style={{ flex: 1 }} disabled={excedido} onClick={confirmarInsumosOk}>
                      Confirmar y agregar
                    </button>
                    <button type="button" className="btn btn-fantasma" onClick={() => setConfirmando(null)}>Cancelar</button>
                  </div>
                  {excedido && <p className="pequeno" style={{ marginTop: 6, color: "var(--error)" }}>No se puede registrar: algún insumo no alcanza.</p>}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </>
  );
}
