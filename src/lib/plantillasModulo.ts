import type { Columna } from "./excel-parser.ts";
import type { Regla } from "./reglas.ts";
import { plantillaPorClave } from "./recetas.ts";

// Regla sugerida para las plantillas que SÍ clasifican como "ventas" (ver
// comentario del segundo lote más abajo): excluye de Reportes cualquier fila
// marcada con el valor de cancelación propio de esa plantilla -- sin esto, un
// Delivery/Evento/etc. cancelado seguía sumando como ingreso real porque
// tipoModulo() clasifica por los ROLES de columna, nunca por el valor de una
// fila. Viene activa de entrada (mismo criterio que las columnas: la
// plantilla ya pre-llena todo sin pedir confirmación paso a paso).
//
// Delega en la receta "excluir_cancelados" (recetas.ts) -- esta función solo
// arma el array mínimo de columnas que esa receta necesita (una "estado"),
// para no tener que reescribir el objeto `{condicion, accion}` acá también.
export function reglaExcluirCancelado(valorCancelado: string): Omit<Regla, "id">[] {
  const columnaEstado: Columna = { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false };
  const construida = plantillaPorClave("excluir_cancelados").construir([columnaEstado], valorCancelado);
  return construida ? [{ ...construida, activa: true, origen: "automatica" }] : [];
}

// Texto humano de la automatización que viene pre-tildada con cada plantilla
// (para mostrarla en el checklist de onboarding) -- reusa la misma frase de la
// galería de automatizaciones (recetas.ts) en vez de inventar una nueva acá.
export function descripcionReglaSugerida(p: { reglasSugeridas?: () => Omit<Regla, "id">[] }): string | null {
  const reglas = p.reglasSugeridas?.();
  if (!reglas || reglas.length === 0) return null;
  const condicion = reglas[0].condicion;
  const valor = condicion.tipo === "campo" ? String(condicion.valor) : "";
  return plantillaPorClave("excluir_cancelados").descripcion(valor);
}

// Columnas iniciales para crear un módulo de Compras o Ventas sin subir Excel
// -- el mismo significado (rol) que ya detecta sugerirRoles, así que el módulo
// queda automáticamente enganchado a Reportes, a la pestaña Compras/Ventas
// (ver tipoModulo) y al botón "+ Registrar compra/venta".
export function plantillaVentas(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "cantidad", label: "Cantidad", tipo: "numero", rol: "cantidad", sospechosa: false },
    { key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "costo", label: "Costo", tipo: "numero", rol: "costo", sospechosa: false },
    { key: "gastos_venta", label: "Gastos de venta", tipo: "numero", rol: "gastos", sospechosa: false },
  ];
}

export function plantillaCompras(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "proveedor", label: "Proveedor", tipo: "texto", rol: "proveedor", sospechosa: false },
    { key: "producto", label: "Producto o concepto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "cantidad", label: "Cantidad", tipo: "numero", rol: "cantidad", sospechosa: false },
    { key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "gastos_compra", label: "Gastos de compra", tipo: "numero", rol: "gastos", sospechosa: false },
  ];
}

// Columna opcional de Ventas/Compras (rol "saldo_pendiente", ya reconocido por
// tipoModulo/Cuentas por cobrar -- ver líneas más abajo) -- por defecto Ventas/
// Compras no la traen (venta/compra al contado, el caso más común), se agrega
// solo si el onboarding pregunta "¿vendes al fiado?"/"¿compras al crédito?" y
// la respuesta es sí (ver dashboard/modulos/nuevo).
export const COLUMNA_SALDO_PENDIENTE: Columna = { key: "saldo_pendiente", label: "Saldo pendiente", tipo: "numero", rol: "saldo_pendiente", sospechosa: false };
export const PREGUNTA_FIADO_VENTAS = "¿Vendes al fiado (el cliente te paga después)?";
export const PREGUNTA_FIADO_COMPRAS = "¿Compras al crédito (le pagas al proveedor después)?";

// Columna opcional de Ventas, sin rol especial (puramente informativa, no
// engancha ningún reporte/cron) -- lista cerrada para que se pueda filtrar/
// agrupar después igual que cualquier campo con opcionesFijas (ej. Estado).
export const COLUMNA_METODO_PAGO: Columna = { key: "metodo_pago", label: "Método de pago", tipo: "texto", rol: null, sospechosa: false, opcionesFijas: ["Efectivo", "Yape/Plin", "Tarjeta"] };
export const PREGUNTA_METODO_PAGO = "¿Quieres anotar con qué método pagó el cliente (efectivo, Yape/Plin, tarjeta)?";

// Columna opcional de Stock -- rol "fecha_vencimiento" (no null): engancha
// gratis con el cron de vencimientos (mismo rol que ya usan Cuentas por pagar/
// Membresías/etc., ver roles.ts), así el aviso "antes de que caduque" funciona
// sin tocar ese cron.
export const COLUMNA_FECHA_VENCIMIENTO_STOCK: Columna = { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false };
export const PREGUNTA_FECHA_VENCIMIENTO_STOCK = "¿Tus productos tienen fecha de vencimiento o lote (para avisarte antes de que caduquen)?";

// Columnas opcionales de Ventas para seguimiento de delivery -- en vez de
// crear un módulo "Delivery" aparte (que no calcula margen, no tiene Costo),
// se agregan a Ventas para que el mismo registro tenga ingreso Y costo. Son
// las mismas 4 columnas de plantillaDelivery() salvo Fecha/Cliente/Pedido/
// Monto, que Ventas ya trae. Con Estado + Cliente/Teléfono presentes, este
// Ventas se vuelve pipeline solo en la Ventanilla de Atención (estructural,
// ver esInterfazAtencion en roles.ts) -- no hace falta nada más para eso.
export const COLUMNAS_DELIVERY_VENTAS: Columna[] = [
  { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
  { key: "direccion", label: "Dirección de entrega", tipo: "texto", rol: "direccion", sospechosa: false },
  { key: "repartidor", label: "Repartidor", tipo: "texto", rol: null, sospechosa: false },
  { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Pendiente", "En camino", "Entregado", "Cancelado"] },
];
export const PREGUNTA_DELIVERY_VENTAS = "¿Recibes pedidos por WhatsApp o haces reparto a domicilio?";

// No agrega columnas: solo activa el flag "usa_mesas" del módulo de Ventas
// (ver migración 48), que a su vez destraba el control "Usar mesas" en la
// pestaña Vender de Atención (varios carritos/clientes en paralelo). Apagado
// por default para cualquier negocio -- la mayoría (bodega, tienda, delivery)
// nunca lo necesita, y mostrarlo igual confundía ("¿por qué me sale esto si
// no soy un restaurante?").
export const PREGUNTA_USA_MESAS_VENTAS = "¿Atiendes mesas, sillas o turnos en paralelo (restaurante, peluquería, spa, cancha)?";

// Plantillas que, además de su checkbox de siempre, pueden marcarse "a
// crédito" (agrega Saldo pendiente a ESE módulo puntual, no a Ventas/Compras)
// -- un Set en vez de un campo nuevo en cada entrada de PLANTILLAS_EXTRA para
// no tener que tocar las otras 16 líneas que no aplican. Alquileres/Matrículas
// se sumaron después de revisar entrevistas reales de cobro_recurrente: la
// morosidad/pago atrasado es tan común ahí como en Membresías. "delivery" ya
// no está acá -- el fiado de delivery ahora es el mismo "¿vendes al fiado?"
// de Ventas, porque Delivery se unificó dentro de Ventas (ver arriba).
export const CLAVES_ADMITEN_CREDITO = new Set(["ordenes_servicio", "membresias", "alquileres", "matriculas"]);

// Mismas columnas que crea el detector de Excel para Stock (crearModuloStockSiPedido
// en upload/auto/route.ts), acá para armarlo también sin Excel: nace vacío, sin
// enlazar a ningún Producto todavía (se enlaza solo, igual que cualquier columna, desde
// "Editar tabla y campos" una vez que haya un módulo de Ventas con productos reales).
export function plantillaStock(): Columna[] {
  return [
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "cantidad", label: "Cantidad", tipo: "numero", rol: null, sospechosa: false },
  ];
}

// Menú (restaurantes): el maestro de platos Y bebidas que se venden al
// cliente final -- lo que ve el mozo en la grilla del Punto de Venta, en vez
// de un Stock real (acá NO se cuenta cantidad, eso sigue viviendo en el
// módulo de Stock de ingredientes/bebidas, ver esMenu en stock.ts). Rol
// "precio" (no "monto": eso clasificaría este módulo como Ventas, ver
// tipoModulo) y "composicion" (texto "Insumo:cantidad, Insumo:cantidad",
// opcional por fila -- vacío = vender este ítem no descuenta nada de Stock;
// para una bebida simple basta una sola línea "Ella misma:1").
export function plantillaMenu(): Columna[] {
  return [
    { key: "producto", label: "Plato o bebida", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "categoria", label: "Categoría", tipo: "texto", rol: "categoria", sospechosa: false },
    { key: "precio", label: "Precio", tipo: "numero", rol: "precio", sospechosa: false },
    { key: "composicion", label: "Composición (opcional)", tipo: "texto", rol: "composicion", sospechosa: false },
  ];
}

// Mismos roles/estructura que plantillaMenu (mismo motor de composición de
// stock.ts, ver esMenu/dispatchDescontarInsumosMenu) con etiquetas genéricas
// en vez de "Plato o bebida" -- para peluquerías, talleres, spas: un servicio
// que descuenta insumos de Stock al realizarse. Se enlaza desde Producto en
// Ventas, o en un módulo "otro" como Órdenes de servicio (ver
// ajustarStockDesdeRegistro, que ya acepta ambos casos).
export function plantillaServiciosInsumos(): Columna[] {
  return [
    { key: "producto", label: "Servicio", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "categoria", label: "Categoría", tipo: "texto", rol: "categoria", sospechosa: false },
    { key: "precio", label: "Precio", tipo: "numero", rol: "precio", sospechosa: false },
    { key: "composicion", label: "Insumos que consume (opcional)", tipo: "texto", rol: "composicion", sospechosa: false },
  ];
}

// Plantillas extra (más allá de Ventas/Compras) para negocios que ya pasaron
// el estadio básico. Regla seguida en la mayoría (Gastos, Cuentas por pagar,
// Activos fijos, Importaciones, Mermas, Producción, Reservas, Traslados):
// nunca combinar "producto" con "monto" en el mismo módulo (tipoModulo las
// clasificaría como "ventas" y aparecerían en el tab de Ventas/reportes de
// ingresos, que no es lo que son) -- cuando el módulo necesita descripción +
// importe junto, el importe usa "costo" en vez de "monto" (no dispara esa
// reclasificación). Tampoco se usan los roles "cliente"/"proveedor" salvo que
// el módulo sea de verdad eso, para no mezclarlos con las pestañas Ventas/
// Compras ni con Clientes/Proveedores.
// EXCEPCIÓN a propósito (2026-12-02): Órdenes de servicio y Consignación SÍ
// usan "cliente" + "monto" reales -- un trabajo cobrado o mercadería vendida
// en consignación ES un ingreso real, no debía quedar afuera de Reportes ni
// de las automatizaciones de seguimiento de clientes/aviso de monto grande.
// Y ningún campo de cantidad se llama literal "Cantidad" junto a un campo
// "producto": esStock() (stock.ts) detecta un módulo de Stock por la
// combinación exacta clave "cantidad" + rol "producto", así que un nombre más
// descriptivo ("Cantidad producida", "Cantidad perdida"...) evita que estas
// plantillas se confundan con Stock.

export function plantillaGastos(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "categoria", label: "Categoría", tipo: "texto", rol: "categoria", sospechosa: false },
    { key: "concepto", label: "Concepto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto", label: "Monto", tipo: "numero", rol: "costo", sospechosa: false },
  ];
}

// A propósito usa rol "proveedor" (clasifica directo como "compras", sin
// depender del nombre de la tabla) y rol "saldo_pendiente": así, a diferencia
// del resto de plantillas extra, ÉSTA sí alimenta una función que ya existe
// (src/lib/cuentasPorPagar.ts + la tarjeta "Cuentas por pagar" de Inicio) en
// vez de ser un concepto aparte con el mismo nombre -- antes de este cambio
// había dos cosas distintas llamadas "Cuentas por pagar" en la app.
export function plantillaCuentasPorPagar(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "proveedor", label: "Proveedor", tipo: "texto", rol: "proveedor", sospechosa: false },
    { key: "concepto", label: "Concepto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto", label: "Monto total", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "saldo_pendiente", label: "Saldo pendiente", tipo: "numero", rol: "saldo_pendiente", sospechosa: false },
    // rol "fecha_vencimiento" (no null): engancha gratis con el cron de
    // vencimientos ya existente (api/cron/vencimientos-push), que ya avisa
    // por push y correo unos días antes para cualquier módulo con "producto" +
    // "fecha_vencimiento" -- acá "concepto" ya tiene rol "producto", así que
    // solo faltaba este rol para avisar de facturas por vencer.
    { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false },
  ];
}

export function plantillaActivosFijos(): Columna[] {
  return [
    { key: "fecha_compra", label: "Fecha de compra", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "activo", label: "Activo", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "categoria", label: "Categoría", tipo: "texto", rol: "categoria", sospechosa: false },
    { key: "codigo", label: "Código / etiqueta", tipo: "texto", rol: "codigo", sospechosa: false },
    { key: "valor", label: "Valor de compra", tipo: "numero", rol: "costo", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Operativo", "En reparación", "De baja"] },
  ];
}

// rol "cliente" en Cliente y "monto" (no "costo") en Monto cobrado (2026-12-02,
// antes ninguno de los 2 tenía rol real): un trabajo entregado y cobrado ES una
// venta real -- sin esto, Órdenes de servicio ni siquiera sumaba en Reportes de
// ingresos, y tipoModulo() (roles.ts) la clasifica "ventas" automáticamente con
// este cambio (cliente+producto ya alcanza), habilitando además las
// automatizaciones de seguimiento de clientes y aviso de monto grande.
export function plantillaOrdenesServicio(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "trabajo", label: "Trabajo a realizar", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Pendiente", "En proceso", "Entregado", "Cancelado"] },
    { key: "monto", label: "Monto cobrado", tipo: "numero", rol: "monto", sospechosa: false },
  ];
}

export function plantillaMermas(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "motivo", label: "Motivo", tipo: "texto", rol: "categoria", sospechosa: false },
    { key: "cantidad_perdida", label: "Cantidad perdida", tipo: "numero", rol: null, sospechosa: false },
    { key: "valor_perdido", label: "Valor perdido", tipo: "numero", rol: "costo", sospechosa: false },
  ];
}

export function plantillaProduccion(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "producto_terminado", label: "Producto terminado", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "cantidad_producida", label: "Cantidad producida", tipo: "numero", rol: null, sospechosa: false },
    { key: "insumos_usados", label: "Insumos usados", tipo: "texto", rol: null, sospechosa: false },
    { key: "costo_produccion", label: "Costo de producción", tipo: "numero", rol: "costo", sospechosa: false },
  ];
}

// Mismo criterio que Órdenes de servicio (2026-12-02): "lugar" con rol "cliente"
// y "monto_a_cobrar" con rol "monto" (antes "costo") -- es dinero que te deben
// por mercadería ya vendida, un ingreso real, no un gasto. Se reclasifica como
// "ventas" en tipoModulo() y habilita seguimiento de clientes / aviso de monto
// grande, igual que Órdenes de servicio.
export function plantillaConsignacion(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "lugar", label: "Local / lugar", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "cantidad_entregada", label: "Cantidad entregada", tipo: "numero", rol: null, sospechosa: false },
    { key: "cantidad_vendida", label: "Cantidad vendida", tipo: "numero", rol: null, sospechosa: false },
    { key: "monto_a_cobrar", label: "Monto a cobrar", tipo: "numero", rol: "monto", sospechosa: false },
  ];
}

export function plantillaReservas(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "hora", label: "Hora", tipo: "texto", rol: null, sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: null, sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    // Opcional de cara al cliente (puede quedar vacía), pero necesaria para el
    // recordatorio automático de la cita de mañana -- ver
    // api/cron/recordatorio-citas, que exige esta misma columna (rol "correo").
    { key: "correo", label: "Correo", tipo: "texto", rol: "correo", sospechosa: false },
    { key: "servicio", label: "Servicio", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Confirmada", "Atendida", "Cancelada", "No asistió"] },
  ];
}

export function plantillaTraslados(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "origen", label: "Almacén origen", tipo: "texto", rol: null, sospechosa: false },
    { key: "destino", label: "Almacén destino", tipo: "texto", rol: null, sospechosa: false },
    { key: "cantidad_trasladada", label: "Cantidad trasladada", tipo: "numero", rol: null, sospechosa: false },
  ];
}

// Segundo lote de plantillas extra. Estas SÍ combinan "cliente" con
// "producto"/"monto" a propósito (cobrar una membresía, un alquiler, un
// proyecto o un evento es un ingreso real, igual que Órdenes de
// servicio/Consignación) -- tipoModulo las clasifica "ventas" y eso es lo
// correcto, no un efecto secundario a evitar. "Importaciones" es la
// excepción: usa "proveedor" a propósito para clasificar "compras".

export function plantillaMembresias(): Columna[] {
  return [
    { key: "fecha_inicio", label: "Fecha de inicio", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "plan", label: "Plan", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto_mensual", label: "Monto mensual", tipo: "numero", rol: "monto", sospechosa: false },
    // rol "fecha_vencimiento" (en vez de null): el cron de vencimientos
    // (ver lib/agenda.ts... src/app/api/cron/vencimientos-push) avisa por
    // push y correo unos días antes -- mismo mecanismo que ya usa Stock
    // para productos físicos, acá aplicado a "cuándo vence la membresía".
    { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Activa", "Vencida", "Cancelada"] },
  ];
}

export function plantillaAlquileres(): Columna[] {
  return [
    { key: "fecha_inicio", label: "Fecha de inicio", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "inquilino", label: "Inquilino", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "propiedad", label: "Propiedad", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto_mensual", label: "Monto mensual", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "fecha_pago", label: "Próxima fecha de pago", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Activo", "Vencido", "Cancelado"] },
  ];
}

export function plantillaMatriculas(): Columna[] {
  return [
    { key: "fecha_inscripcion", label: "Fecha de inscripción", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "alumno", label: "Alumno", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono_apoderado", label: "Teléfono del apoderado", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "curso", label: "Curso", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "mensualidad", label: "Mensualidad", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Activa", "Vencida", "Cancelada"] },
  ];
}

export function plantillaObras(): Columna[] {
  return [
    { key: "fecha_inicio", label: "Fecha de inicio", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "proyecto", label: "Proyecto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "presupuesto", label: "Presupuesto", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "avance", label: "Avance (%)", tipo: "numero", rol: null, sospechosa: false },
    { key: "fecha_fin_estimada", label: "Fecha fin estimada", tipo: "fecha", rol: null, sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["En curso", "Pausada", "Finalizada", "Cancelada"] },
    // rol "saldo_pendiente": con esto solo, el proyecto aparece solo en
    // "Cuentas por cobrar" (ver cuentasPorCobrar.ts, ya genérico por rol para
    // cualquier módulo que clasifique como ventas) -- así se registran los
    // adelantos/pagos parciales restando a mano el saldo real, sin ningún
    // código nuevo: Obras ya clasifica como "ventas" (cliente+producto+monto).
    { key: "saldo_pendiente", label: "Saldo pendiente", tipo: "numero", rol: "saldo_pendiente", sospechosa: false },
  ];
}

// Checklist de hitos por proyecto: NO es una columna nueva dentro de Obras
// (una fila de Frondix es plana, no admite una sublista) -- es un módulo
// propio, con una columna "Proyecto" para enlazar a mano (Editar tabla y
// campos > Enlaces) con la columna "Proyecto" real de Obras. Una vez
// enlazado, DynamicTable YA muestra los hitos de cada obra como "registros
// relacionados" (relacionesEntrantes, mecanismo genérico existente) -- cero
// código nuevo de UI o del motor, solo esta plantilla.
export function plantillaHitosProyecto(): Columna[] {
  return [
    { key: "proyecto", label: "Proyecto", tipo: "texto", rol: null, sospechosa: false },
    { key: "hito", label: "Hito / tarea", tipo: "texto", rol: null, sospechosa: false },
    { key: "fecha_objetivo", label: "Fecha objetivo", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Pendiente", "En curso", "Hecho"] },
  ];
}

export function plantillaEventos(): Columna[] {
  return [
    { key: "fecha_evento", label: "Fecha del evento", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "tipo_evento", label: "Tipo de evento", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Confirmado", "Realizado", "Cancelado"] },
  ];
}

export function plantillaDelivery(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "pedido", label: "Pedido", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "direccion", label: "Dirección de entrega", tipo: "texto", rol: "direccion", sospechosa: false },
    { key: "repartidor", label: "Repartidor", tipo: "texto", rol: null, sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Pendiente", "En camino", "Entregado", "Cancelado"] },
  ];
}

export function plantillaAlquilerEquipos(): Columna[] {
  return [
    { key: "fecha_salida", label: "Fecha de salida", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
    { key: "telefono", label: "Teléfono", tipo: "texto", rol: "telefono", sospechosa: false },
    { key: "equipo", label: "Equipo", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false },
    // rol "fecha_vencimiento" (no null): mismo motivo que Cuentas por pagar --
    // engancha gratis con el cron de vencimientos (producto + fecha_vencimiento),
    // avisando cuando un equipo prestado no se devolvió a tiempo.
    { key: "fecha_devolucion", label: "Fecha de devolución", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false },
    { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Prestado", "Vencido", "Devuelto", "Cancelado"] },
  ];
}

export function plantillaImportaciones(): Columna[] {
  return [
    { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
    { key: "proveedor", label: "Proveedor", tipo: "texto", rol: "proveedor", sospechosa: false },
    { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
    { key: "costo_producto", label: "Costo del producto", tipo: "numero", rol: "monto", sospechosa: false },
    { key: "flete", label: "Flete", tipo: "numero", rol: null, sospechosa: false },
    { key: "aduana", label: "Aduana / aranceles", tipo: "numero", rol: null, sospechosa: false },
    { key: "costo_total", label: "Costo total", tipo: "numero", rol: "costo", sospechosa: false },
  ];
}

// Catálogo para ofrecerlas en una UI (selector de plantillas, etc.) sin tener
// que importar cada función una por una en cada lugar que las necesite.
// Categorías para la pantalla de selección (/dashboard/modulos/nuevo y la app
// nativa): en vez de mostrar las 9 plantillas de una, primero se pregunta
// "¿qué tipo de negocio tenés?" -- mismo patrón ya usado para Ventas/Compras/
// Stock/Proveedor/Cliente en el menú de Módulos. El orden importa: es el
// orden en que se muestran las categorías.
// `ventasPorDefecto`/`comprasPorDefecto`: si el checklist de este rubro trae
// Ventas/Compras pre-tildadas. Antes TODO rubro las traía tildadas sin
// excepción, sin importar si ese modelo de negocio las necesita -- bug real
// reportado (un gimnasio terminaba con Ventas+Compras+Membresías cuando el
// ingreso ya lo cubre Membresías). Sigue habiendo un checkbox para activarlas
// a mano si el usuario sí las necesita, esto solo cambia el valor de entrada.
export const CATEGORIAS_MODULOS = [
  { clave: "stock_local", titulo: "Tengo un local con stock", descripcion: "Ej. bodegas, minimarkets, farmacias, ferreterías: productos físicos que se vencen, se dañan o se mueven entre locales.", ventasPorDefecto: true, comprasPorDefecto: true },
  { clave: "servicios", titulo: "Cobro por trabajos o servicios", descripcion: "Ej. talleres mecánicos, peluquerías, consultorios, restaurantes con delivery: cobras por un trabajo o una cita, no por un producto.", ventasPorDefecto: true, comprasPorDefecto: false },
  { clave: "produccion", titulo: "Fabrico o produzco algo", descripcion: "Ej. panaderías, talleres de costura, carpinterías: transformas insumos en un producto terminado.", ventasPorDefecto: true, comprasPorDefecto: true },
  { clave: "finanzas", titulo: "Control financiero", descripcion: "Ej. negocios que alquilan su local, importan mercadería o tienen equipos propios: gastos, deudas con proveedores, activos.", ventasPorDefecto: false, comprasPorDefecto: false },
  { clave: "consignacion", titulo: "Vendo para otros", descripcion: "Ej. artesanos, autores independientes: dejas mercadería en otro local para que te la vendan.", ventasPorDefecto: true, comprasPorDefecto: false },
  { clave: "cobro_recurrente", titulo: "Cobro recurrente o membresías", descripcion: "Ej. gimnasios, academias, colegios, alquiler de propiedades: un cliente te paga cada mes.", ventasPorDefecto: false, comprasPorDefecto: false },
  { clave: "proyectos", titulo: "Trabajo por proyectos o eventos", descripcion: "Ej. constructoras, contratistas, organizadores de eventos: cada cliente es un proyecto con fecha y presupuesto propio.", ventasPorDefecto: true, comprasPorDefecto: false },
] as const;

// `reglasSugeridas` se agrega explícito como `undefined` en las plantillas que
// no clasifican como "ventas" (ver comentario arriba de las funciones): así
// TypeScript infiere la misma forma de objeto en las 17 entradas y el resto
// del código puede leer `p.reglasSugeridas?.()` sin importar cuál sea.
export const PLANTILLAS_EXTRA = [
  { clave: "gastos", nombre: "Gastos operativos", descripcion: "Alquiler, sueldos, servicios: lo que gastas aparte de lo que compras para revender.", categoria: "finanzas", columnas: plantillaGastos, reglasSugeridas: undefined },
  { clave: "cuentas_por_pagar", nombre: "Cuentas por pagar", descripcion: "Lo que tú le debes a proveedores o servicios, con fecha de vencimiento.", categoria: "finanzas", columnas: plantillaCuentasPorPagar, reglasSugeridas: undefined },
  { clave: "activos_fijos", nombre: "Activos fijos", descripcion: "Maquinaria, computadoras, vehículos del negocio (no para vender).", categoria: "finanzas", columnas: plantillaActivosFijos, reglasSugeridas: undefined },
  { clave: "importaciones", nombre: "Importaciones", descripcion: "Costo real de lo que traes del extranjero: producto, flete y aduana juntos.", categoria: "finanzas", columnas: plantillaImportaciones, reglasSugeridas: undefined },
  { clave: "ordenes_servicio", nombre: "Órdenes de servicio", descripcion: "Para talleres y reparaciones: seguir un trabajo desde que entra hasta que se entrega.", categoria: "servicios", columnas: plantillaOrdenesServicio, reglasSugeridas: () => reglaExcluirCancelado("Cancelado") },
  { clave: "delivery", nombre: "Delivery / pedidos a domicilio", descripcion: "Pedidos con dirección de entrega y repartidor, hasta que se marcan entregados.", categoria: "servicios", columnas: plantillaDelivery, reglasSugeridas: () => reglaExcluirCancelado("Cancelado") },
  { clave: "alquiler_equipos", nombre: "Alquiler de equipos", descripcion: "Qué prestaste, a quién y cuándo tiene que devolverlo.", categoria: "servicios", columnas: plantillaAlquilerEquipos, reglasSugeridas: () => reglaExcluirCancelado("Cancelado") },
  { clave: "mermas", nombre: "Mermas / pérdidas", descripcion: "Productos vencidos, dañados o perdidos, separado de las ventas reales.", categoria: "stock_local", columnas: plantillaMermas, reglasSugeridas: undefined },
  { clave: "produccion", nombre: "Producción / insumos", descripcion: "Cuánto fabricas y qué insumos usas, para calcular el costo real por unidad.", categoria: "produccion", columnas: plantillaProduccion, reglasSugeridas: undefined },
  { clave: "consignacion", nombre: "Consignación", descripcion: "Mercadería que dejas en otro local para que te la vendan y te paguen después.", categoria: "consignacion", columnas: plantillaConsignacion, reglasSugeridas: undefined },
  { clave: "reservas", nombre: "Reservas / citas", descripcion: "Para salones, clínicas o talleres con cita previa: agenda de turnos.", categoria: "servicios", columnas: plantillaReservas, reglasSugeridas: undefined },
  { clave: "traslados", nombre: "Traslados entre almacenes", descripcion: "Mover stock entre locales o almacenes sin que parezca una venta o compra.", categoria: "stock_local", columnas: plantillaTraslados, reglasSugeridas: undefined },
  { clave: "membresias", nombre: "Membresías", descripcion: "Gimnasios, academias, clubes: cobro mensual con fecha de vencimiento.", categoria: "cobro_recurrente", columnas: plantillaMembresias, reglasSugeridas: () => reglaExcluirCancelado("Cancelada") },
  { clave: "alquileres", nombre: "Alquileres", descripcion: "Propiedades o locales que alquilas, con inquilino y fecha de pago.", categoria: "cobro_recurrente", columnas: plantillaAlquileres, reglasSugeridas: () => reglaExcluirCancelado("Cancelado") },
  { clave: "matriculas", nombre: "Matrículas", descripcion: "Colegios, institutos, guarderías: mensualidad por alumno.", categoria: "cobro_recurrente", columnas: plantillaMatriculas, reglasSugeridas: () => reglaExcluirCancelado("Cancelada") },
  { clave: "obras", nombre: "Obras / proyectos", descripcion: "Construcción o contratistas: presupuesto y avance por proyecto.", categoria: "proyectos", columnas: plantillaObras, reglasSugeridas: () => reglaExcluirCancelado("Cancelada") },
  { clave: "hitos_proyecto", nombre: "Hitos de proyecto", descripcion: "Lista de tareas/hitos por proyecto -- enlázala a tu módulo de Obras para verla junto a cada proyecto.", categoria: "proyectos", columnas: plantillaHitosProyecto, reglasSugeridas: undefined },
  { clave: "eventos", nombre: "Eventos", descripcion: "Fiestas, catering, eventos corporativos: un cobro por cada evento.", categoria: "proyectos", columnas: plantillaEventos, reglasSugeridas: () => reglaExcluirCancelado("Cancelado") },
  { clave: "menu", nombre: "Menú (restaurante)", descripcion: "Platos y bebidas que vendes, con precio -- enlázalo desde Producto en Ventas para que el Punto de Venta lo use como catálogo.", categoria: "servicios", columnas: plantillaMenu, reglasSugeridas: undefined },
  { clave: "servicios_insumos", nombre: "Servicios con insumos", descripcion: "Peluquerías, talleres, spas: un servicio que descuenta productos de tu Stock al realizarse. Enlázalo desde Producto en Ventas o en Órdenes de servicio.", categoria: "servicios", columnas: plantillaServiciosInsumos, reglasSugeridas: undefined },
] as const;

// Preguntas sí/no del onboarding (ver dashboard/modulos/nuevo), una por cada
// plantilla de la categoría elegida, en vez de hacer leer las 19 descripciones
// de PLANTILLAS_EXTRA de una. Las categorías de una sola plantilla (producción,
// consignación) no tienen entrada acá -- la categoría ya deja claro cuál es, no
// hace falta volver a preguntarlo. `dependeDe` oculta la pregunta hasta que la
// de esa clave esté marcada (Hitos de proyecto no tiene sentido sin Obras).
export const PREGUNTAS_POR_CATEGORIA: Record<string, { clave: string; pregunta: string; dependeDe?: string }[]> = {
  stock_local: [
    { clave: "traslados", pregunta: "¿Trabajas con más de un local o almacén?" },
    { clave: "mermas", pregunta: "¿Registras mermas (vencido, dañado, perdido) aparte de las ventas?" },
  ],
  servicios: [
    { clave: "ordenes_servicio", pregunta: "¿Trabajas con órdenes de reparación o taller?" },
    { clave: "alquiler_equipos", pregunta: "¿Alquilas equipos?" },
    { clave: "reservas", pregunta: "¿Trabajas con reservas o citas?" },
    { clave: "menu", pregunta: "¿Tienes un menú de platos o bebidas?" },
    { clave: "servicios_insumos", pregunta: "¿Algún servicio descuenta productos de tu Stock al realizarlo (peluquería, taller)?" },
  ],
  // "mermas" es de la categoría stock_local (ver PLANTILLAS_EXTRA) -- se
  // incluye acá a propósito, confirmado por entrevistas reales a productores.
  produccion: [
    { clave: "mermas", pregunta: "¿Tienes merma, desperdicio o fallas de calidad que quieras registrar aparte?" },
  ],
  finanzas: [
    { clave: "gastos", pregunta: "¿Llevas gastos operativos aparte de tus compras?" },
    { clave: "cuentas_por_pagar", pregunta: "¿Tienes deudas con proveedores por pagar?" },
    { clave: "activos_fijos", pregunta: "¿Tienes maquinaria o equipos propios que no vendes?" },
    { clave: "importaciones", pregunta: "¿Importas mercadería del extranjero?" },
  ],
  cobro_recurrente: [
    { clave: "membresias", pregunta: "¿Cobras membresías mensuales?" },
    { clave: "alquileres", pregunta: "¿Alquilas propiedades o locales?" },
    { clave: "matriculas", pregunta: "¿Cobras matrícula o mensualidad por alumno?" },
  ],
  proyectos: [
    { clave: "obras", pregunta: "¿Trabajas por obras o proyectos con presupuesto?" },
    { clave: "hitos_proyecto", pregunta: "¿Quieres seguir hitos o tareas de cada obra?", dependeDe: "obras" },
    { clave: "eventos", pregunta: "¿Cobras por evento (fiestas, catering)?" },
  ],
};

// Atajo opcional sobre PREGUNTAS_POR_CATEGORIA: en vez de dejar que el
// usuario marque a mano cada pregunta de su rubro, elige primero el tipo de
// negocio concreto (ej. "Gimnasio" dentro de "Cobro recurrente") y eso marca
// solo las preguntas de ESE rubro que son típicas de ese negocio (las demás
// quedan sin marcar, el usuario las puede tocar igual después). Nunca toca
// las preguntas genéricas (fiado, método de pago, etc., ver PREGUNTA_* más
// abajo) -- esas son rasgos del negocio, no del tipo específico.
// "consignacion" queda sin entrada a propósito: no tiene preguntas propias en
// PREGUNTAS_POR_CATEGORIA, no hay nada que un tipo específico pudiera marcar.
export const TIPOS_NEGOCIO_POR_CATEGORIA: Record<string, { clave: string; etiqueta: string; marca: string[] }[]> = {
  stock_local: [
    { clave: "bodega", etiqueta: "Bodega, minimarket o abarrotes", marca: ["mermas"] },
    { clave: "farmacia", etiqueta: "Farmacia o botica", marca: ["mermas"] },
    { clave: "ferreteria", etiqueta: "Ferretería o materiales de construcción", marca: [] },
    { clave: "cadena", etiqueta: "Tengo más de un local o almacén", marca: ["traslados"] },
    { clave: "otro_stock", etiqueta: "Otro negocio con stock", marca: [] },
  ],
  servicios: [
    { clave: "taller", etiqueta: "Taller mecánico o de reparaciones", marca: ["ordenes_servicio", "servicios_insumos"] },
    { clave: "peluqueria", etiqueta: "Peluquería, barbería o spa", marca: ["reservas", "servicios_insumos"] },
    { clave: "consultorio", etiqueta: "Consultorio (médico, dental, legal...)", marca: ["reservas"] },
    { clave: "restaurante", etiqueta: "Restaurante, cafetería o food truck", marca: ["menu"] },
    { clave: "alquiler_equipo_servicio", etiqueta: "Alquilo equipos (cámaras, herramientas, inflables...)", marca: ["alquiler_equipos"] },
    { clave: "otro_servicio", etiqueta: "Otro servicio", marca: [] },
  ],
  produccion: [
    { clave: "panaderia", etiqueta: "Panadería o pastelería", marca: ["mermas"] },
    { clave: "textil", etiqueta: "Taller de costura o textil", marca: [] },
    { clave: "carpinteria", etiqueta: "Carpintería o metalmecánica", marca: [] },
    { clave: "otra_produccion", etiqueta: "Otra producción", marca: [] },
  ],
  finanzas: [
    { clave: "alquila_local", etiqueta: "Alquilo el local donde funciono", marca: ["gastos"] },
    { clave: "importa", etiqueta: "Importo mercadería del extranjero", marca: ["importaciones", "cuentas_por_pagar"] },
    { clave: "tiene_activos", etiqueta: "Tengo maquinaria o equipos propios", marca: ["activos_fijos"] },
    { clave: "control_general", etiqueta: "Quiero control financiero general (gastos y deudas)", marca: ["gastos", "cuentas_por_pagar"] },
    { clave: "otro_finanzas", etiqueta: "Otro", marca: [] },
  ],
  cobro_recurrente: [
    { clave: "gimnasio", etiqueta: "Gimnasio o academia deportiva", marca: ["membresias"] },
    { clave: "colegio", etiqueta: "Colegio, instituto o academia educativa", marca: ["matriculas"] },
    { clave: "alquiler_propiedad", etiqueta: "Alquiler de propiedades o locales", marca: ["alquileres"] },
    { clave: "otro_recurrente", etiqueta: "Otro cobro recurrente (club, suscripción...)", marca: [] },
  ],
  proyectos: [
    { clave: "constructora", etiqueta: "Constructora o contratista", marca: ["obras", "hitos_proyecto"] },
    { clave: "eventos_negocio", etiqueta: "Organizador de eventos (fiestas, catering...)", marca: ["eventos"] },
    { clave: "otro_proyecto", etiqueta: "Otro trabajo por proyectos", marca: [] },
  ],
};
