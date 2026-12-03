// Contenido de las 7 landings por rubro (/soluciones/[rubro]) -- plan de marketing,
// sección "Estrategia de tráfico orgánico" (s3) y "Calendario de contenido" (s5).
// Cada entrada apunta a la misma búsqueda real de la tabla de s3; la landing a su vez
// enlaza al signup con sus propios UTMs (ver src/lib/utm.ts) para medir conversión por rubro.
export interface LandingRubro {
  slug: string;
  keyword: string; // búsqueda objetivo (para metadata y como referencia de SEO)
  eyebrow: string;
  h1: string;
  intro: string;
  metaDescription: string;
  moduloDestacado: string; // módulo real de PLANTILLAS_EXTRA que resuelve el dolor
  dolores: { titulo: string; texto: string }[];
  // Captura real del módulo de este rubro ya lleno de datos (public/capturas/<slug>.jpg) --
  // sacada de una cuenta de muestra, no de datos de ningún cliente real.
  captura: string;
}

export const LANDINGS_RUBRO: LandingRubro[] = [
  {
    slug: "bodegas",
    captura: "/capturas/bodegas.jpg",
    keyword: "control de inventario para bodega",
    eyebrow: "Para bodegas y minimarkets",
    h1: "Controla el stock de tu bodega sin perder ventas",
    intro:
      "Entre el Excel que nadie actualiza a tiempo y el cuaderno de \"fiados\", es fácil que un producto se acabe sin que te enteres, o que vendas algo que ya no tienes. Frondix ordena tu inventario desde el mismo Excel que ya usas.",
    metaDescription:
      "Control de inventario para bodegas y minimarkets: stock que se ajusta solo con cada venta, alertas antes de que se acabe un producto. Empieza gratis desde tu Excel.",
    moduloDestacado: "Stock",
    dolores: [
      { titulo: "Se te acaba sin avisar", texto: "Un producto se agota y recién te enteras cuando un cliente lo pide y no lo tienes." },
      { titulo: "El Excel se desactualiza", texto: "Nadie resta el stock a tiempo, así que el número que ves no es el real." },
      { titulo: "No sabes qué se mueve más", texto: "Sin reportes claros, es difícil saber en qué producto conviene reponer primero." },
      { titulo: "Fiados sin control", texto: "Lo que te deben los clientes vive en la memoria o en un cuaderno aparte, no en un solo lugar." },
    ],
  },
  {
    slug: "talleres",
    captura: "/capturas/talleres.jpg",
    keyword: "software para taller mecánico",
    eyebrow: "Para talleres y servicios",
    h1: "Órdenes de servicio con seguimiento automático, sin perder ningún trabajo",
    intro:
      "Entre el vehículo que entra, las piezas que se usan y el cliente que hay que avisar cuando está listo, es fácil que algo se pierda en el camino. Frondix sigue cada orden de servicio de principio a fin.",
    metaDescription:
      "Software para taller mecánico, peluquería o cualquier negocio de servicios: sigue cada orden desde que entra hasta que se entrega, con seguimiento automático al cliente.",
    moduloDestacado: "Órdenes de servicio",
    dolores: [
      { titulo: "Se te pasa avisar al cliente", texto: "El trabajo ya está listo, pero nadie se acordó de escribirle." },
      { titulo: "No sabes en qué va cada orden", texto: "Sin un estado claro, cuesta saber qué trabajos están pendientes y cuáles ya se entregaron." },
      { titulo: "Perdiste la cuenta de qué se usó", texto: "Las piezas o insumos de cada trabajo se anotan aparte, sin relación con el costo real." },
      { titulo: "Cancelados que siguen contando", texto: "Un trabajo cancelado sigue apareciendo como pendiente o como venta en tus reportes." },
    ],
  },
  {
    slug: "restaurantes",
    captura: "/capturas/restaurantes.jpg",
    keyword: "sistema de pedidos para restaurante",
    eyebrow: "Para restaurantes con delivery",
    h1: "Organiza tus pedidos de delivery sin depender de un Excel",
    intro:
      "Entre los pedidos que llegan por WhatsApp, el delivery en camino y la cocina que necesita saber qué preparar, un Excel se queda corto rápido. Frondix ordena cada pedido con su estado real.",
    metaDescription:
      "Sistema de pedidos para restaurantes con delivery: cada pedido con su dirección, repartidor y estado, hasta que se marca entregado. Empieza gratis.",
    moduloDestacado: "Delivery / pedidos a domicilio",
    dolores: [
      { titulo: "Pedidos que se pierden", texto: "Entre el WhatsApp, la llamada y la nota en papel, algún pedido se queda sin atender." },
      { titulo: "No sabes qué está en camino", texto: "Sin un estado por pedido, es difícil saber qué ya salió y qué sigue en cocina." },
      { titulo: "El menú vive aparte del inventario", texto: "No hay relación real entre lo que vendes y los insumos que se gastan." },
      { titulo: "Reportes que no cuadran", texto: "Al cierre del día, sumar las ventas reales a mano toma más tiempo del que debería." },
    ],
  },
  {
    slug: "alquileres",
    captura: "/capturas/alquileres.jpg",
    keyword: "sistema para alquiler de equipos",
    eyebrow: "Para alquiler de equipos y propiedades",
    h1: "Lleva el control de tus alquileres y vencimientos sin perder ninguno",
    intro:
      "Entre equipos que no vuelven a tiempo y propiedades con pagos atrasados, llevar la cuenta a mano se vuelve un riesgo real para tu flujo de caja. Frondix te avisa antes de que un vencimiento se pase.",
    metaDescription:
      "Sistema para alquiler de equipos o propiedades: controla qué prestaste, a quién y cuándo vence, con alertas automáticas antes de cada vencimiento.",
    moduloDestacado: "Alquiler de equipos",
    dolores: [
      { titulo: "No sabes qué no ha vuelto", texto: "Un equipo prestado hace semanas sigue \"afuera\" sin que nadie lo note." },
      { titulo: "Pagos atrasados sin alerta", texto: "Te enteras de que un inquilino no pagó recién cuando revisas el Excel a mano." },
      { titulo: "Gastos del negocio sin orden", texto: "Alquiler, sueldos y servicios se mezclan con lo que de verdad genera el negocio." },
      { titulo: "Activos sin seguimiento", texto: "La maquinaria o los equipos propios no tienen un registro claro de dónde están." },
    ],
  },
  {
    slug: "consignacion",
    captura: "/capturas/consignacion.jpg",
    keyword: "control de consignación excel",
    eyebrow: "Para artesanos y ventas por consignación",
    h1: "Sabe qué se vendió en consignación sin perder la cuenta",
    intro:
      "Cuando dejas tu mercadería en otro local para que te la vendan, es fácil perder el hilo de cuánto se vendió, cuánto queda y cuánto te deben. Frondix lleva esa cuenta por ti.",
    metaDescription:
      "Control de consignación para artesanos: qué mercadería dejaste, cuánto se vendió y cuánto te deben, sin depender de la memoria del otro local.",
    moduloDestacado: "Consignación",
    dolores: [
      { titulo: "No sabes cuánto queda", texto: "El local donde dejaste tu mercadería no siempre te avisa qué se vendió." },
      { titulo: "Pierdes la cuenta de lo que te deben", texto: "Sin un registro propio, confías en que el otro local te diga la cifra correcta." },
      { titulo: "Cada punto de venta, un Excel distinto", texto: "Si dejas mercadería en varios locales, llevar la cuenta de cada uno por separado se vuelve un lío." },
      { titulo: "No sabes qué se vende más", texto: "Sin reportes, es difícil saber qué producto conviene seguir dejando en consignación." },
    ],
  },
  {
    slug: "gimnasios",
    captura: "/capturas/gimnasios.jpg",
    keyword: "software para gimnasio pequeño",
    eyebrow: "Para gimnasios y academias",
    h1: "Automatiza el cobro de membresías mensuales",
    intro:
      "Entre recordar a quién le toca pagar este mes y perseguir a quien se atrasó, administrar membresías a mano quita tiempo que podrías usar en tus clientes. Frondix te avisa antes de cada vencimiento.",
    metaDescription:
      "Software para gimnasios y academias: controla las membresías de cada cliente, con alertas automáticas antes de que vence el pago mensual.",
    moduloDestacado: "Membresías",
    dolores: [
      { titulo: "No sabes a quién le toca pagar", texto: "Sin un registro claro, revisar quién está al día en membresía toma tiempo cada mes." },
      { titulo: "Se te pasa un vencimiento", texto: "Un cliente deja de pagar y nadie se da cuenta hasta que ya pasaron varios días." },
      { titulo: "Matrículas y membresías mezcladas", texto: "El cobro inicial y el mensual terminan en la misma hoja, sin distinguirse." },
      { titulo: "No hay seguimiento al cliente", texto: "No existe un aviso automático para recordarle a alguien que su pago está por vencer." },
    ],
  },
  {
    slug: "constructoras",
    captura: "/capturas/constructoras.jpg",
    keyword: "control de gastos por obra",
    eyebrow: "Para constructoras y contratistas",
    h1: "Controla los gastos de cada obra sin perder una factura",
    intro:
      "Cada obra tiene su propio presupuesto, sus propios gastos y su propio avance -- mezclarlos todos en una sola hoja hace casi imposible saber si una obra puntual está dejando ganancia o pérdida. Frondix separa cada proyecto.",
    metaDescription:
      "Control de gastos por obra para constructoras y contratistas: presupuesto, gastos y avance de cada proyecto, por separado y siempre actualizado.",
    moduloDestacado: "Obras / proyectos",
    dolores: [
      { titulo: "No sabes si una obra da ganancia", texto: "Los gastos de varios proyectos se mezclan y es difícil saber el resultado real de uno solo." },
      { titulo: "Facturas que se pierden", texto: "Entre tantos proveedores y obras, algún comprobante termina sin registrarse." },
      { titulo: "El avance vive aparte del gasto", texto: "No hay relación clara entre cuánto se ha avanzado y cuánto se ha gastado en esa obra." },
      { titulo: "Hitos sin seguimiento", texto: "Las tareas o entregas pendientes de cada proyecto no están ligadas a ese proyecto en ningún lado." },
    ],
  },
];

export function landingPorSlug(slug: string): LandingRubro | undefined {
  return LANDINGS_RUBRO.find((l) => l.slug === slug);
}
