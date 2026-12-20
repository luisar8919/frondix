// "Rol" = qué significa una columna para el negocio (no solo su tipo de dato).
// El asistente lo necesita para saber, por ejemplo, cuál es el monto de una venta.
export type RolColumna = "monto" | "fecha" | "cliente" | "producto" | "servicio" | "telefono" | "costo" | "proveedor" | "gastos" | "tipo_movimiento" | "stock" | "cantidad" | "stock_minimo" | "documento" | "direccion" | "correo" | "saldo_pendiente" | "codigo" | "categoria" | "unidad_medida" | "precio_mayorista" | "precio_minorista" | "descuento" | "estado" | "fecha_vencimiento" | "precio" | "composicion";

export const ROLES: { valor: RolColumna; etiqueta: string }[] = [
  { valor: "monto", etiqueta: "Monto (importe de la venta o movimiento)" },
  { valor: "costo", etiqueta: "Costo (lo que te costó vender o producir)" },
  { valor: "gastos", etiqueta: "Gastos adicionales (envío, comisión, etc.)" },
  { valor: "cantidad", etiqueta: "Cantidad (unidades de ese movimiento)" },
  { valor: "fecha", etiqueta: "Fecha" },
  { valor: "fecha_vencimiento", etiqueta: "Fecha de vencimiento (te avisamos antes de que llegue)" },
  { valor: "cliente", etiqueta: "Cliente" },
  { valor: "proveedor", etiqueta: "Proveedor (a quién le compras)" },
  { valor: "producto", etiqueta: "Producto (artículo físico que vendes o compras)" },
  { valor: "servicio", etiqueta: "Servicio (membresía, plan, trabajo... no se cuenta como inventario)" },
  { valor: "telefono", etiqueta: "Teléfono (para WhatsApp)" },
  { valor: "documento", etiqueta: "RUC / DNI" },
  { valor: "direccion", etiqueta: "Dirección" },
  { valor: "correo", etiqueta: "Correo electrónico" },
  { valor: "tipo_movimiento", etiqueta: "Tipo de movimiento (si cada fila dice si es venta o compra)" },
  { valor: "estado", etiqueta: "Estado (lista de pasos: Pendiente, En proceso, Cancelado...)" },
  { valor: "stock", etiqueta: "Stock (cuánto tienes ahora de ese producto)" },
  { valor: "stock_minimo", etiqueta: "Stock mínimo (para avisarte cuando se esté agotando)" },
  { valor: "saldo_pendiente", etiqueta: "Saldo pendiente (venta a crédito, lo que todavía te deben)" },
  { valor: "codigo", etiqueta: "Código del producto (SKU)" },
  { valor: "categoria", etiqueta: "Categoría" },
  { valor: "unidad_medida", etiqueta: "Unidad de medida (kg, unidad, caja...)" },
  { valor: "precio_mayorista", etiqueta: "Precio mayorista" },
  { valor: "precio_minorista", etiqueta: "Precio minorista" },
  { valor: "precio", etiqueta: "Precio (de un plato o producto del Menú, sin ser una venta en sí)" },
  { valor: "composicion", etiqueta: "Composición (insumos de Stock que descuenta vender este ítem del Menú)" },
  { valor: "descuento", etiqueta: "Descuento aplicado (% o monto fijo)" },
];

// El orden importa: "Teléfono del cliente" debe caer en telefono, no en cliente,
// "Nombre del producto" en producto, no en cliente, "proveedor" antes que
// "cliente" porque si no "Nombre del proveedor" caería en cliente (su patrón
// incluye "nombre"), y "costo" antes que "monto" no hace falta porque sus
// patrones no se cruzan (ninguna palabra de costo aparece en el patrón de monto).
// "gastos" no tiene regla acá a propósito: su significado se superpone con
// "costo" (que ya reconoce la palabra "gasto") -- se asigna a mano o viene
// ya puesto en las plantillas de Compras/Ventas (ver plantillasModulo.ts),
// nunca por detección automática, para no competir con "costo" en Excels reales.
const REGLAS: { rol: RolColumna; patron: RegExp; tipo?: string }[] = [
  { rol: "telefono", patron: /tel|cel|whats|movil|fono/ },
  // documento/direccion/correo van antes que cliente/proveedor por la misma razón
  // que telefono: "Correo del cliente" o "RUC del proveedor" deben caer en su rol
  // específico, no en el genérico (que además matchea "nombre" muy ancho).
  { rol: "documento", patron: /\bruc\b|\bdni\b|documento/, tipo: "texto" },
  { rol: "direccion", patron: /direccion|domicilio/, tipo: "texto" },
  { rol: "correo", patron: /correo|email|e-mail/, tipo: "texto" },
  // Va antes que "fecha" (más abajo) por lo mismo que documento/direccion/correo:
  // "Fecha de vencimiento" no debe caer en el rol genérico.
  { rol: "fecha_vencimiento", patron: /venc(e|i)miento|caduc|expira/, tipo: "fecha" },
  { rol: "fecha", patron: /fecha|date/, tipo: "fecha" },
  { rol: "tipo_movimiento", patron: /^tipo$|tipo.*(movim|transac|registro)/, tipo: "texto" },
  // Antes exigía el nombre exacto "Estado"/"Status" -- en la práctica real los
  // Excels casi siempre lo nombran con sufijo (Estado_Cita, Estado_Pedido,
  // Estado_Factura...), y esa variante nunca se detectaba. Se saca el ancla
  // ^$ para aceptar cualquier columna que contenga la palabra.
  { rol: "estado", patron: /estado|status/, tipo: "texto" },
  { rol: "stock_minimo", patron: /stock.?min|minimo|reorden|punto.?de.?pedido/, tipo: "numero" },
  { rol: "stock", patron: /^stock$|inventario|existencia/, tipo: "numero" },
  { rol: "unidad_medida", patron: /unidad.*medida|unid\.?\s*med/, tipo: "texto" },
  { rol: "cantidad", patron: /^cant(idad)?\.?$|unidades|^qty$|^unid\.?$/, tipo: "numero" },
  { rol: "saldo_pendiente", patron: /saldo|pendiente|por.?cobrar|deuda/, tipo: "numero" },
  // mayorista/minorista/descuento/precio van antes que "monto" porque su
  // patrón incluye "precio" -- "Precio mayorista" caería en monto genérico
  // si no. "precio" (bare) SE SACÓ del patrón de "monto": un "Precio" en una
  // hoja de inventario (lo que cuesta un producto, ver rol "precio" arriba)
  // no es lo mismo que un "Monto"/"Venta"/"Importe" real -- confundirlos
  // hacía que un Excel de Stock (ej. Ferretería con columna "Precio") se
  // clasificara como Ventas y exigiera un "Cliente" que nunca tuvo.
  { rol: "precio_mayorista", patron: /mayorista/, tipo: "numero" },
  { rol: "precio_minorista", patron: /minorista/, tipo: "numero" },
  { rol: "descuento", patron: /descuento/, tipo: "numero" },
  { rol: "precio", patron: /precio/, tipo: "numero" },
  // Honorario/Tarifa/Flete/Presupuesto/Capital/Cobrado son el "monto" real en
  // negocios de servicios B2B (contadores, agencias, transporte,
  // constructoras, prestamistas) -- antes solo se reconocía vocabulario de
  // retail (venta/importe/total), y esas columnas quedaban sin ningún rol,
  // bloqueando "Ventas por mes"/"Flujo de caja".
  { rol: "monto", patron: /monto|venta|importe|total|ingreso|entrada|tarifa|honorario|flete|presupuesto|capital|cobrad/, tipo: "numero" },
  { rol: "servicio", patron: /^servicio\.?s?$/, tipo: "texto" },
  { rol: "costo", patron: /costo|gasto|egreso/, tipo: "numero" },
  { rol: "codigo", patron: /\bsku\b|codigo/, tipo: "texto" },
  { rol: "categoria", patron: /categoria|rubro/, tipo: "texto" },
  { rol: "producto", patron: /producto|juego|item|articulo|descripcion|concepto|detalle/, tipo: "texto" },
  { rol: "proveedor", patron: /proveedor|vendedor|distribuidor/, tipo: "texto" },
  // "dueño"/"dueno" (normalizar() saca tildes, incluida la ñ) se agrega como
  // sinónimo real de cliente (veterinarias, talleres...). El "nombre" bare
  // queda, pero con un freno: si la MISMA columna también nombra a una
  // mascota (ej. "Nombre_Mascota"), no es la persona que paga y no debe caer
  // en Cliente -- bug real encontrado en la prueba de 20 escenarios
  // (Veterinaria, donde el dueño real quedaba sin rol).
  { rol: "cliente", patron: /cliente|comprador|due.?o|(?!.*mascota).*nombre/, tipo: "texto" },
];

// "servicio" es un ALIAS de "producto" para toda la lógica de negocio (tipo de
// módulo, campos obligatorios, Punto de Venta, enlaces a Stock/Menú/
// Servicios...) -- la única diferencia real es la etiqueta que ve el usuario
// al elegir el rol de una columna. Nunca agregar un chequeo nuevo que compare
// `c.rol === "producto"` a secas sobre una columna que el usuario pudo haber
// etiquetado: usar este helper, o una columna "Servicio" dejaría de
// detectarse ahí. (Las columnas de catálogos que el sistema arma solo
// -Stock/Menú/Servicios- sí siguen usando el literal "producto" a propósito,
// nunca varían.)
export function esRolProducto(rol: RolColumna | null | ""): boolean {
  return rol === "producto" || rol === "servicio";
}

export function normalizar(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

// Para la columna "Tipo de movimiento": a qué lado (venta/compra) cae cada
// valor de fila, usado por el divisor automático (ver lib/divisor.ts).
export function esVenta(valor: unknown): boolean {
  return /venta|ingreso|entrada/.test(normalizar(String(valor ?? "")));
}

export function esCompra(valor: unknown): boolean {
  return /compra|egreso|salida/.test(normalizar(String(valor ?? "")));
}

// Propone un rol por columna (máximo una columna por rol). Es solo una
// sugerencia: la UI la muestra y el usuario la confirma o la cambia.
export function sugerirRoles(
  columnas: { key: string; label: string; tipo: string }[]
): Record<string, RolColumna> {
  const asignados: Record<string, RolColumna> = {};
  // Un "Precio" bare (sin "mayorista"/"minorista") es ambiguo entre el rol
  // "precio" (plato de Menú) y "precio_minorista" (venta al público) -- ver
  // el comentario de REGLAS más arriba. Cuando la misma tabla también trae
  // una columna de Costo, el patrón real es de inventario/reventa (Bodega,
  // Ferretería, Boutique, Carpintería...), no de un Menú de platos -- un
  // Menú real casi nunca registra el costo de cada plato en el mismo Excel.
  // Encontrado en la prueba de 20 escenarios: 7 de 7 casos de "Precio" mal
  // clasificado como Menú traían también una columna de Costo.
  const hayCosto = columnas.some((c) => /costo|gasto|egreso/.test(normalizar(c.label)));
  for (const { rol, patron, tipo } of REGLAS) {
    const rolEfectivo = rol === "precio" && hayCosto ? "precio_minorista" : rol;
    const candidata = columnas.find(
      (c) => !(c.key in asignados) && patron.test(normalizar(c.label)) && (!tipo || c.tipo === tipo)
    );
    if (candidata) asignados[candidata.key] = rolEfectivo;
  }
  return asignados;
}

// En qué pestaña (Compras/Ventas) cae un módulo, según los roles que ya tiene
// marcados -- no es un campo nuevo que haya que elegir, se deduce de lo mismo
// que ya alimenta los reportes. "Proveedor" manda (es la señal más clara de
// que es un gasto/compra); si no, Producto+Monto o Cliente (con Producto o
// Monto también presente) lo marca como venta.
//
// "Concepto"+"Monto" o un simple "Cliente" también aparecen en módulos que NO
// son ventas (Gastos operativos, Cuentas por pagar, subidos por Excel con
// nombres de columna genéricos) -- nombreTabla es la única señal disponible
// para distinguirlos ahí (el nombre de la hoja/tabla, ej. "Gastos
// operativos"), así que cuando ese nombre suena claramente a salida de
// dinero se descarta la clasificación de venta aunque los roles calcen.
// "Cliente" sin ningún Producto/Monto (ej. una agenda de Reservas) tampoco
// cuenta como venta: una referencia a un cliente no es, por sí sola, un
// movimiento de dinero.
export type TipoModulo = "compras" | "ventas" | "otro";

const PALABRAS_NO_VENTA = /\bgastos?\b|\begresos?\b|\bpagar\b|\bdeudas?\b|\bpasivos?\b/;

export function tipoModulo(roles: (RolColumna | null | "")[], nombreTabla?: string): TipoModulo {
  const presentes = new Set(roles.filter(Boolean));
  const tieneProducto = roles.some(esRolProducto);
  if (presentes.has("proveedor")) return "compras";
  if (nombreTabla && PALABRAS_NO_VENTA.test(normalizar(nombreTabla))) return "otro";
  if (presentes.has("cliente") && (tieneProducto || presentes.has("monto"))) return "ventas";
  if (tieneProducto && presentes.has("monto")) return "ventas";
  return "otro";
}

// Un dataset "sirve" para la Ventanilla de Atención (ver VentanillaAtencion.tsx
// y la interfaz "Interfaces" de BarraPanel) cuando trae un Estado de lista
// cerrada Y un contacto real -- por estructura, nunca por el nombre del
// módulo, así que Reservas/Delivery/Alquileres/etc. entran solos.
export function esInterfazAtencion(columnas: { rol: RolColumna | null; opcionesFijas?: string[] | null }[]): boolean {
  return (
    columnas.some((c) => c.rol === "estado" && (c.opcionesFijas?.length ?? 0) > 0) &&
    columnas.some((c) => c.rol === "cliente" || c.rol === "telefono")
  );
}

// Roles que, SI la tabla tiene una columna marcada así, no se puede dejar en blanco
// al registrar (a mano o editando) -- sin esto se guardaban ventas/compras sin
// monto ni producto ni contraparte, que después ni Reportes ni Seguimiento pueden
// usar. No son los únicos campos del módulo, solo los mínimos para que el registro
// tenga sentido de negocio; "otro" (una tabla sin clasificar) no obliga nada.
const OBLIGATORIOS_POR_TIPO: Record<TipoModulo, RolColumna[]> = {
  ventas: ["monto", "producto", "cliente"],
  compras: ["monto", "producto", "proveedor"],
  otro: [],
};

export function camposObligatorios(tipo: TipoModulo): RolColumna[] {
  return OBLIGATORIOS_POR_TIPO[tipo];
}

// Roles numéricos donde un valor negativo no tiene sentido de negocio (un monto,
// un costo o una cantidad negativa es casi siempre un error de tipeo, no una
// operación real) -- "stock" queda afuera a propósito: negativo ahí SÍ es válido
// (se vendió algo antes de registrar que se compró, ver lib/stock.ts).
const ROLES_SIN_NEGATIVOS = new Set<RolColumna>(["monto", "costo", "gastos", "cantidad", "saldo_pendiente", "precio_mayorista", "precio_minorista", "precio", "descuento"]);

export function admiteNegativos(rol: RolColumna | null | ""): boolean {
  return !rol || !ROLES_SIN_NEGATIVOS.has(rol);
}

// Mismas reglas que el formulario (ver DynamicForm.tsx), del lado del servidor --
// el formulario ya las aplica, pero POST/PATCH de /api/records se pueden llamar
// directo sin pasar por él, así que no alcanza con validar solo en el cliente.
export function validarCamposRegistro(
  columnas: { key: string; label: string; rol: RolColumna | null; tipo: string }[],
  datos: Record<string, unknown>,
  nombreTabla?: string
): string | null {
  const obligatorios = new Set(camposObligatorios(tipoModulo(columnas.map((c) => c.rol), nombreTabla)));
  for (const c of columnas) {
    const rolEfectivo = c.rol === "servicio" ? "producto" : c.rol;
    if (!rolEfectivo || !obligatorios.has(rolEfectivo)) continue;
    const v = datos[c.key];
    if (v === null || v === undefined || String(v).trim() === "") return `Falta completar "${c.label}".`;
  }
  for (const c of columnas) {
    if (c.tipo !== "numero") continue;
    const v = datos[c.key];
    if (v === null || v === undefined || v === "") continue;
    if (Number.isNaN(Number(v))) return `"${c.label}" debe ser un número.`;
    if (!admiteNegativos(c.rol) && Number(v) < 0) return `"${c.label}" no puede ser negativo.`;
  }
  return null;
}

// Una tabla es "confusa" para las reglas de arriba cuando no reconocieron nada, o cuando
// muchas columnas quedaron marcadas "sospechosa" (el encabezado en realidad era un dato).
// En ese caso conviene ofrecer la sugerencia por IA en vez de dejar todo en blanco.
export function estructuraConfusa(columnas: { rol: string | null; sospechosa: boolean }[]): boolean {
  if (columnas.length === 0) return false;
  const sinNingunRol = columnas.every((c) => !c.rol);
  const proporcionSospechosa = columnas.filter((c) => c.sospechosa).length / columnas.length;
  return sinNingunRol || proporcionSospechosa > 0.4;
}
