// "Reglas" = condición -> acción por módulo (modelo mental: Gambit System de
// FFXII -- elegís el "detonante" (cualquier campo ya mapeado del módulo, no
// solo Estado) y el umbral que lo activa -- pero evaluando TODAS las reglas
// activas que matcheen, en orden, no solo la primera: varios efectos de un
// mismo evento (ej. "Cancelado" -> excluir de reportes Y "siempre" -> ajustar
// stock) deben poder dispararse juntos, no competir entre sí. Vocabulario
// cerrado a propósito: nunca texto libre/código, solo lo que el usuario arma
// desde dropdowns en ReglasModulo.
//
// SOLO tipos y constantes acá -- sin ninguna lógica de ejecución ni imports de
// Node/servidor (Firebase, WhatsApp, admin de Supabase). ReglasModulo.tsx (un
// componente cliente) importa este archivo para los tipos/constantes del
// formulario; si la lógica de aplicarReglasDesdeRegistro viviera en el mismo
// archivo, Next.js intenta empaquetar sus imports de servidor (firebase-admin,
// que usa fs/net/tls) para el navegador y el build se rompe. Esa lógica vive
// en reglasAplicar.ts (servidor, nunca importado desde un componente cliente).
//
// "campo" es el tipo normal (cualquier columna del módulo, con el operador
// que corresponda a su tipo -- igual/distinto para texto, también
// mayor/menor para número). "estado" queda como alias legado SOLO para leer
// reglas guardadas antes de esta generalización (equivale a "campo" con
// operador "es") -- nunca se vuelve a escribir desde la UI.
export type Operador = "es" | "no_es" | "mayor" | "mayor_igual" | "menor" | "menor_igual";

export const OPERADORES_TEXTO: { valor: Operador; etiqueta: string }[] = [
  { valor: "es", etiqueta: "es igual a" },
  { valor: "no_es", etiqueta: "es distinto de" },
];
export const OPERADORES_NUMERO: { valor: Operador; etiqueta: string }[] = [
  { valor: "es", etiqueta: "es igual a" },
  { valor: "no_es", etiqueta: "es distinto de" },
  { valor: "mayor", etiqueta: "es mayor que" },
  { valor: "mayor_igual", etiqueta: "es mayor o igual que" },
  { valor: "menor", etiqueta: "es menor que" },
  { valor: "menor_igual", etiqueta: "es menor o igual que" },
];

// Detonante: cuándo se evalúa la regla. Legado (undefined) = las 3, mismo
// comportamiento que antes de que existiera este campo -- nunca se vuelve a
// guardar undefined desde la UI, siempre un array explícito.
export type Evento = "creacion" | "modificacion" | "eliminacion";
export const EVENTOS: { valor: Evento; etiqueta: string }[] = [
  { valor: "creacion", etiqueta: "Creación" },
  { valor: "modificacion", etiqueta: "Modificación" },
  { valor: "eliminacion", etiqueta: "Eliminación" },
];

// Canal de un aviso al DUEÑO/usuario de Frondix (no al cliente final, eso es
// enviar_correo_cliente). WhatsApp queda afuera a propósito: Meta solo deja
// mandar texto libre si le escribiste primero en las últimas 24h (fuera de
// esa ventana hace falta una plantilla pre-aprobada de estructura fija), y
// acá el titulo/mensaje son texto libre que el usuario escribe en la Regla --
// nunca puede ir por WhatsApp sin romper esa regla de Meta. Los 2 avisos de
// sistema con copy fija (clientes inactivos, vencimientos) sí usan WhatsApp,
// pero eso vive en los cron de api/cron/*, no acá.
export type Canal = "push" | "correo" | "telegram";
export const CANALES_AVISO: { valor: Canal; etiqueta: string }[] = [
  { valor: "push", etiqueta: "App (push)" },
  { valor: "correo", etiqueta: "Correo" },
  { valor: "telegram", etiqueta: "Telegram" },
];

export type Condicion =
  | { tipo: "siempre" }
  // `compararColumnaKey`, si está presente, ignora `valor` (literal) y compara
  // contra el valor de ESE OTRO campo del mismo registro en su lugar -- ej.
  // "Cantidad > Stock mínimo". `valor` sigue siendo obligatorio en el tipo
  // (vacío si no se usa) para no bifurcar la unión en 2 formas de "campo".
  | { tipo: "campo"; columnaKey: string; operador: Operador; valor: string; compararColumnaKey?: string }
  | { tipo: "estado"; columnaKey: string; valor: string }; // legado, ver comentario arriba

export type Accion =
  | { tipo: "excluir_de_reportes" }
  | { tipo: "cambiar_estado"; columnaKey: string; valor: string }
  // reusa stock.ts tal cual -- ver comentario en reglasAplicar.ts. Por
  // defecto (permitirSinStock ausente/false) una venta que dejaría el Stock o
  // algún insumo en negativo se BLOQUEA antes de guardarse (ver
  // stockAlcanzaParaVenta en stock.ts, llamado desde records/[datasetId]
  // ANTES del insert -- único caso donde una regla puede impedir que el
  // registro se cree, el resto son "mejor esfuerzo" después de guardar).
  // `permitirSinStock: true` vuelve al comportamiento de antes: la venta se
  // guarda igual y queda marcada "_venta_prometida" (ver ventasPrometidas.ts).
  | { tipo: "ajustar_stock"; permitirSinStock?: boolean }
  // Activa el seguimiento (misma tabla y mecanismo que el checkbox manual de
  // /dashboard/seguimiento) para el cliente del campo rol "cliente" de este
  // registro -- el cron ya existente (api/cron/seguimiento-push) se encarga
  // de avisar si se queda callado, no hace falta nada más acá.
  | { tipo: "agregar_seguimiento" }
  // Avisa a todos los miembros de la empresa, por los canales elegidos
  // (ver Canal arriba). `canales` ausente/vacío = legado, equivale a
  // `["push"]` (el único canal que existía antes de agregar `canales`).
  | { tipo: "notificacion_push"; titulo: string; mensaje: string; canales?: Canal[] }
  // A diferencia de notificacion_push (al DUEÑO, por Firebase), esto manda un
  // correo real al CLIENTE del negocio, al campo con rol "correo" de ESE
  // registro. El asunto se arma solo con el nombre de la empresa al momento
  // de enviar (ver reglasAplicar.ts), no se guarda acá.
  // `incluirLinkSeguimiento`: agrega al final un link público de solo
  // lectura (/seguimiento/[datasetId]/[recordId]) con el estado actual del
  // registro -- requiere que el módulo tenga una columna rol "estado" (si
  // no, el link no se agrega, ver reglasAplicar.ts). El propio id del
  // registro (uuid real) es el secreto del link, igual criterio que las
  // URLs firmadas de adjuntos: no hace falta un toggle "público" aparte.
  | { tipo: "enviar_correo_cliente"; mensaje: string; incluirLinkSeguimiento?: boolean }
  // Para Ventas de un PRODUCTO TERMINADO (ej. "Lomo saltado") que en realidad
  // consume varios insumos del mismo Stock enlazado (carne, papa, cebolla) --
  // `receta` es texto plano "Insumo:cantidad, Insumo:cantidad" (parseado en
  // reglasAplicar.ts), cantidad POR UNIDAD vendida. Reusa sumarCampoEnlazado
  // tal cual para cada insumo (mismo mecanismo de ajustar_stock, solo que
  // contra varias filas del Stock en vez de una).
  | { tipo: "descontar_insumos"; receta: string }
  // Generaliza ajustar_stock a CUALQUIER campo de CUALQUIER módulo enlazado
  // (no solo Stock) -- ej. sumar 1 a "Visitas" en Clientes por cada venta, o
  // fijar "Último estado" a "Entregado" en el Pedido enlazado. Mismo patrón
  // de "buscar fila por el valor enlazado, sumar/fijar o crear" que
  // ajustarStock() en stock.ts, pero sin Kardex (eso es específico de Stock).
  // `columnaEnlaceKey` es una columna de ESTE módulo con `.enlace`;
  // `columnaObjetivoKey` es el campo a modificar en el dataset enlazado.
  // `modo: "sumar"` usa `delta` (numérico, negativo = restar, el único modo
  // posible si el campo objetivo es numérico); `modo: "fijar"` (el único
  // posible si es texto) usa `valor` como literal -- "fijar" es idempotente
  // (sin deshacer/rehacer como "sumar" en una edición, ver reglasAplicar.ts).
  // `modo` ausente = legado, equivale a "sumar" (reglas guardadas antes de
  // esta generalización). `deltaColumnaKey`, si está presente, ignora la
  // MAGNITUD de `delta` y usa en su lugar el valor de ESE campo numérico de
  // ESTE registro (ej. la "Cantidad" real de la venta, no un -1 fijo) -- el
  // SIGNO de `delta` se conserva como dirección (sumar vs. restar). Mismo
  // patrón que ajustarStockDesdeRegistro en stock.ts (columna rol "cantidad",
  // con piso de 1 si no es un número válido o es <= 0).
  | { tipo: "sumar_campo_enlazado"; columnaEnlaceKey: string; columnaObjetivoKey: string; delta: number; deltaColumnaKey?: string; modo?: "sumar" | "fijar"; valor?: string }
  // Borra directamente el registro que acaba de disparar la regla -- ej. "si
  // Cantidad <= 0 -> eliminar este registro". Solo tiene efecto en creación/
  // modificación (ver reglasAplicar.ts): en un registro que ya se está
  // eliminando no hay nada que borrar de nuevo.
  | { tipo: "eliminar_registro" };

export interface Regla {
  id: string;
  activa: boolean;
  // "automatica" = la creó el sistema (enlace de stock, sugerencia de plantilla) -- informativo
  // para la UI (ver ReglasModulo), no cambia en nada cómo se evalúa.
  origen: "automatica" | "manual";
  // undefined = legado, equivale a las 3 (ver Evento arriba).
  evento?: Evento[];
  condicion: Condicion;
  accion: Accion;
}

export function condicionCumple(condicion: Condicion, datos: Record<string, unknown>): boolean {
  if (condicion.tipo === "siempre") return true;
  if (condicion.tipo === "estado") return String(datos[condicion.columnaKey] ?? "").trim() === condicion.valor;

  const crudo = datos[condicion.columnaKey];
  const comparado = condicion.compararColumnaKey ? datos[condicion.compararColumnaKey] : condicion.valor;
  if (condicion.operador === "es") return String(crudo ?? "").trim() === String(comparado ?? "").trim();
  if (condicion.operador === "no_es") return String(crudo ?? "").trim() !== String(comparado ?? "").trim();

  // Resto de operadores son numéricos (mayor/menor): si cualquiera de los 2
  // lados no es un número real, la condición simplemente no matchea -- nunca
  // un error, un campo de texto con un operador numérico solo no dispara.
  const num = Number(crudo);
  const umbral = Number(comparado);
  if (!Number.isFinite(num) || !Number.isFinite(umbral)) return false;
  if (condicion.operador === "mayor") return num > umbral;
  if (condicion.operador === "mayor_igual") return num >= umbral;
  if (condicion.operador === "menor") return num < umbral;
  return num <= umbral; // menor_igual
}
