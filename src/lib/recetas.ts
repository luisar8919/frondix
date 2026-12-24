import type { Columna } from "./excel-parser.ts";
import type { Regla } from "./reglas.ts";
import { tipoModulo, esRolProducto, camposObligatorios } from "./roles.ts";
import { esStock } from "./stock.ts";

// "Catálogo de automatizaciones" (antes "Recetas" -- renombrado para no
// chocar con el Menú de restaurante, que sí usa "receta" para la composición
// de insumos de un plato) = reglas pre-armadas para quien no quiere ver
// Campo/Operador/Acción: un ícono, una frase en español llano y A LO SUMO un
// valor a completar (un número o un texto). El editor técnico (ReglasModulo,
// "modo avanzado") sigue intacto para lo que no entra en ninguna plantilla.
//
// CENTRALIZACIÓN (pedido explícito): este archivo es el ÚNICO lugar que arma
// el objeto `{condicion, accion}` de cada plantilla -- cualquier otro punto
// del código que necesite crear una de estas reglas sola (el espejo de
// "Ajustar Stock" al crear un enlace Producto->Stock, las sugeridas de
// plantillasModulo.ts al crear un módulo nuevo) llama a `construir()` de acá
// en vez de repetir el literal. Así, si un día hay que cambiar CÓMO se arma
// una plantilla (como se hizo a mano este mismo día, migrando el ajuste de
// Stock de la acción fija a una genérica con cantidad real), se cambia en un
// solo lugar.
//
// `coincideCon` reconoce una plantilla activa aunque la regla se haya armado
// a mano desde el editor avanzado (misma forma = misma plantilla) -- no hace
// falta que haya pasado por `construir()` para contar como "ya activa".
export interface PlantillaAutomatizacion {
  clave: string;
  icono: string;
  titulo: string;
  tipoValor: "numero" | "texto" | "ninguno";
  valorPorDefecto: string;
  descripcion: (valor: string) => string;
  // true = solo tiene sentido para un rubro puntual (detectado por estructura:
  // la columna exacta de esa plantilla + un valor de Estado que solo esa
  // plantilla trae de fábrica -- nunca por el nombre del módulo). Se muestran
  // en su propia sección de la galería, separadas de las generales (ver
  // RecetasModulo.tsx), y solo si de verdad aplican (nunca se listan apagadas).
  especifica: boolean;
  aplicaA: (columnas: Columna[], nombre: string) => boolean;
  // Qué le falta al módulo para poder usarla -- se muestra en la tarjeta
  // deshabilitada cuando `aplicaA` da false (ver comentario de la galería
  // completa en RecetasModulo.tsx).
  requisito: string;
  // Lista cerrada de valores para el campo (ej. los opcionesFijas reales de
  // Estado) -- si existe, la UI muestra un <select> en vez de un input libre.
  opcionesValor?: (columnas: Columna[]) => string[] | null;
  construir: (columnas: Columna[], valor: string) => Omit<Regla, "id"> | null;
  coincideCon: (regla: Regla, columnas: Columna[]) => boolean;
  extraerValor: (regla: Regla) => string;
  // Cuando `aplicaA` da false SOLO porque falta UNA columna puntual (no porque
  // el módulo sea de otro tipo), esto devuelve esa columna lista para crear +
  // el valor por defecto para rellenar en las filas YA EXISTENTES (ver
  // migración 47, rellenar_campo_nuevo) -- así la UI puede ofrecer "Activar"
  // igual, agregando el campo sola, en vez de solo mostrar el requisito
  // apagado. Devuelve null si no hay nada seguro que agregar: ya existe una
  // columna con esa clave (editarla no es "agregar"), o automatizaciones como
  // ajustar_stock/descontar_insumos_por_venta que necesitan un ENLACE manual
  // a otro módulo que no se puede adivinar solo. A propósito NO se ofrece
  // para cliente_por_defecto/seguimiento_automatico/aviso_registro_grande:
  // agregar rol "cliente" o "monto" reclasifica el módulo entero como
  // "ventas" en tipoModulo() (roles.ts) si ya tiene "producto" -- un efecto
  // secundario grande (aparece en Reportes de ingresos) para algo que se
  // presenta como "prender un aviso", así que esos 3 se quedan con el
  // comportamiento de siempre (apagados hasta que el campo se agregue a mano
  // desde "Editar tabla y campos", a conciencia).
  columnaFaltante?: (columnas: Columna[], nombre: string) => { columna: Columna; valorDefecto: string | number } | null;
}

const col = (columnas: Columna[], rol: string) => columnas.find((c) => c.rol === rol);
const valorCondicionCampo = (r: Regla) => (r.condicion.tipo === "campo" ? r.condicion.valor : r.condicion.tipo === "estado" ? r.condicion.valor : "");

export const PLANTILLAS_AUTOMATIZACION: PlantillaAutomatizacion[] = [
  {
    clave: "ajustar_stock",
    especifica: false,
    icono: "📦",
    titulo: "Ajustar Stock automáticamente",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Cada venta o compra descuenta o suma la Cantidad real en el Stock enlazado.",
    requisito: "Este módulo debe ser de Ventas o Compras, con un Producto enlazado a un módulo de Stock.",
    aplicaA: (columnas, nombre) => {
      const tipo = tipoModulo(columnas.map((c) => c.rol), nombre);
      return (tipo === "ventas" || tipo === "compras") && !!columnas.find((c) => esRolProducto(c.rol))?.enlace;
    },
    construir: () => ({ activa: true, origen: "automatica", condicion: { tipo: "siempre" }, accion: { tipo: "ajustar_stock" } }),
    // Reconoce también la versión homologada a mano (sumar_campo_enlazado con
    // la Cantidad real en vez de la acción fija "ajustar_stock", ver la
    // migración de la cuenta de prueba) -- misma función, forma distinta.
    // Sin esto, "Activar" crearía una SEGUNDA regla de ajuste y el Stock se
    // descontaría doble en cada venta.
    coincideCon: (r, columnas) => {
      if (r.accion.tipo === "ajustar_stock") return true;
      if (r.accion.tipo !== "sumar_campo_enlazado") return false;
      const a = r.accion;
      if (a.modo === "fijar") return false;
      const cEnlace = columnas.find((c) => c.key === a.columnaEnlaceKey);
      return a.columnaObjetivoKey === "cantidad" && esRolProducto(cEnlace?.rol ?? null) && !!cEnlace?.enlace;
    },
    extraerValor: () => "",
  },
  {
    clave: "aviso_registro_grande",
    especifica: false,
    icono: "🔔",
    titulo: "Avisarme en registros grandes",
    tipoValor: "numero",
    valorPorDefecto: "500",
    descripcion: (v) => `Te avisamos cuando el Monto de un registro supere ${v}.`,
    requisito: "Necesita un campo con significado \"Monto\".",
    aplicaA: (columnas) => !!col(columnas, "monto"),
    construir: (columnas, valor) => {
      const cMonto = col(columnas, "monto");
      if (!cMonto) return null;
      return {
        activa: true, origen: "manual", evento: ["creacion"],
        condicion: { tipo: "campo", columnaKey: cMonto.key, operador: "mayor", valor },
        accion: { tipo: "notificacion_push", titulo: "Registro grande", mensaje: `Se registró un monto mayor a ${valor}` },
      };
    },
    // Por ESTRUCTURA (condición Monto > algo + push), no por el título exacto
    // -- reconoce también una regla armada a mano con un mensaje propio
    // ("Venta grande", "Compra grande"...), no solo la creada por esta plantilla.
    coincideCon: (r, columnas) => {
      const cMonto = col(columnas, "monto");
      return !!cMonto && r.accion.tipo === "notificacion_push" && r.condicion.tipo === "campo" && r.condicion.columnaKey === cMonto.key && r.condicion.operador === "mayor" && !r.condicion.compararColumnaKey;
    },
    extraerValor: valorCondicionCampo,
  },
  {
    clave: "notificacion_personalizada",
    especifica: false,
    icono: "📣",
    titulo: "Enviarme una notificación personalizada",
    tipoValor: "texto",
    valorPorDefecto: "Se registró un movimiento nuevo en este módulo.",
    descripcion: (v) => `Cada vez que se cree un registro nuevo acá, te llega este mensaje: "${v}".`,
    requisito: "",
    aplicaA: () => true,
    construir: (columnas, valor) => ({
      activa: true, origen: "manual", evento: ["creacion"],
      condicion: { tipo: "siempre" },
      accion: { tipo: "notificacion_push", titulo: "Aviso personalizado", mensaje: valor || "Se registró un movimiento nuevo en este módulo." },
    }),
    // Por estructura (push + "siempre" + SOLO en creación), no por el mensaje
    // en sí -- así reconoce la plantilla activa sin importar qué texto hayas
    // puesto, y "Actualizar" la encuentra para editarla en vez de duplicarla.
    coincideCon: (r) => r.accion.tipo === "notificacion_push" && r.accion.titulo === "Aviso personalizado" && r.condicion.tipo === "siempre" && !!r.evento && r.evento.length === 1 && r.evento[0] === "creacion",
    extraerValor: (r) => (r.accion.tipo === "notificacion_push" ? r.accion.mensaje : ""),
  },
  {
    clave: "notificar_cliente_correo",
    especifica: false,
    icono: "📧",
    titulo: "Enviarle un correo al cliente",
    tipoValor: "texto",
    valorPorDefecto: "Gracias por tu compra. Cualquier consulta, escríbenos.",
    descripcion: (v) => `Cada vez que se cree un registro nuevo con su correo cargado, le llega este mensaje: "${v}".`,
    requisito: "Necesita un campo con significado \"Correo electrónico\".",
    aplicaA: (columnas) => !!col(columnas, "correo"),
    construir: (columnas, valor) => ({
      activa: true, origen: "manual", evento: ["creacion"],
      condicion: { tipo: "siempre" },
      accion: { tipo: "enviar_correo_cliente", mensaje: valor || "Gracias por tu compra. Cualquier consulta, escríbenos." },
    }),
    // Por estructura (igual criterio que "notificacion_personalizada"): no
    // importa el texto del mensaje, importa que sea ESTA acción en "siempre"
    // + solo creación. Excluye la variante con link de seguimiento (recipe
    // aparte, "enviar_link_seguimiento_correo") aunque comparta accion.tipo.
    coincideCon: (r) => r.accion.tipo === "enviar_correo_cliente" && !r.accion.incluirLinkSeguimiento && r.condicion.tipo === "siempre" && !!r.evento && r.evento.length === 1 && r.evento[0] === "creacion",
    extraerValor: (r) => (r.accion.tipo === "enviar_correo_cliente" ? r.accion.mensaje : ""),
    columnaFaltante: (columnas) => {
      if (col(columnas, "correo") || columnas.some((c) => c.key === "correo")) return null;
      return { columna: { key: "correo", label: "Correo electrónico", tipo: "texto", rol: "correo", sospechosa: false }, valorDefecto: "" };
    },
  },
  {
    clave: "enviar_link_seguimiento_correo",
    especifica: false,
    icono: "🔗",
    titulo: "Enviarle el link de seguimiento por correo",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Cada vez que se cree un registro nuevo con su correo cargado, le llega un link público donde puede ver el estado actual (ej. \"En camino\", \"Entregado\") sin necesitar cuenta.",
    requisito: "Necesita un campo con significado \"Correo electrónico\" y una columna de Estado.",
    // A diferencia de "notificar_cliente_correo", acá SÍ exige una columna de
    // Estado -- sin eso el link no tendría nada que mostrar. No se ofrece
    // columnaFaltante para Estado (no es un campo simple con un default
    // razonable, a diferencia de Correo): si el módulo no la tiene, esta
    // recipe directamente no aparece.
    aplicaA: (columnas) => !!col(columnas, "correo") && columnas.some((c) => c.rol === "estado"),
    construir: () => ({
      activa: true, origen: "manual", evento: ["creacion"],
      condicion: { tipo: "siempre" },
      accion: { tipo: "enviar_correo_cliente", mensaje: "Puedes seguir el estado de tu pedido en este link:", incluirLinkSeguimiento: true },
    }),
    coincideCon: (r) => r.accion.tipo === "enviar_correo_cliente" && !!r.accion.incluirLinkSeguimiento && r.condicion.tipo === "siempre" && !!r.evento && r.evento.length === 1 && r.evento[0] === "creacion",
    extraerValor: () => "",
    columnaFaltante: (columnas) => {
      if (col(columnas, "correo") || columnas.some((c) => c.key === "correo")) return null;
      return { columna: { key: "correo", label: "Correo electrónico", tipo: "texto", rol: "correo", sospechosa: false }, valorDefecto: "" };
    },
  },
  {
    clave: "aviso_eliminacion",
    especifica: false,
    icono: "🗑️",
    titulo: "Avisarme si se elimina un registro",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Te avisamos apenas se borra cualquier fila de este módulo.",
    requisito: "",
    aplicaA: () => true,
    construir: () => ({
      activa: true, origen: "manual", evento: ["eliminacion"],
      condicion: { tipo: "siempre" },
      accion: { tipo: "notificacion_push", titulo: "Registro eliminado", mensaje: "Se eliminó un registro" },
    }),
    // Igual criterio: por estructura (push + evento SOLO eliminación), no por
    // el título -- "Venta eliminada" cuenta igual que "Registro eliminado".
    coincideCon: (r) => r.accion.tipo === "notificacion_push" && r.condicion.tipo === "siempre" && !!r.evento && r.evento.length === 1 && r.evento[0] === "eliminacion",
    extraerValor: () => "",
  },
  {
    clave: "excluir_cancelados",
    especifica: false,
    icono: "🚫",
    titulo: "No contar los cancelados en Reportes",
    tipoValor: "texto",
    valorPorDefecto: "Cancelado",
    descripcion: (v) => `Si el Estado queda en "${v}", no se suma como ingreso en Reportes.`,
    requisito: "Necesita un campo \"Estado\" con una lista cerrada de valores (ej. Pendiente/Cancelado).",
    aplicaA: (columnas) => (col(columnas, "estado")?.opcionesFijas?.length ?? 0) > 0,
    opcionesValor: (columnas) => col(columnas, "estado")?.opcionesFijas ?? null,
    construir: (columnas, valor) => {
      const cEstado = col(columnas, "estado");
      if (!cEstado) return null;
      return {
        activa: true, origen: "manual",
        condicion: { tipo: "campo", columnaKey: cEstado.key, operador: "es", valor },
        accion: { tipo: "excluir_de_reportes" },
      };
    },
    coincideCon: (r, columnas) => {
      const cEstado = col(columnas, "estado");
      return !!cEstado && r.accion.tipo === "excluir_de_reportes" && (r.condicion.tipo === "campo" || r.condicion.tipo === "estado") && r.condicion.columnaKey === cEstado.key;
    },
    extraerValor: valorCondicionCampo,
    columnaFaltante: (columnas) => {
      if (columnas.some((c) => c.key === "estado")) return null; // ya hay una columna "estado", pero sin lista cerrada -- no es un campo "faltante", hay que editarla a mano
      return { columna: { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Activo", "Cancelado"] }, valorDefecto: "Activo" };
    },
  },
  {
    clave: "cliente_por_defecto",
    especifica: false,
    icono: "🔄",
    titulo: "Completar Cliente si queda vacío",
    tipoValor: "texto",
    valorPorDefecto: "Cliente mostrador",
    descripcion: (v) => `Si no se escribe un Cliente, se completa solo con "${v}".`,
    requisito:
      "Necesita un campo con significado \"Cliente\" de texto libre (sin lista cerrada), en un módulo donde Cliente no sea obligatorio -- en Ventas/Compras el Cliente nunca puede quedar vacío, así que ahí esta regla no tendría nada que hacer. Si tu módulo tiene un campo de cliente que no aparece acá, revisa que tenga ese significado marcado en \"Editar módulo y campos\" (algunas plantillas, como Reservas/citas, no lo traen así de fábrica) -- PERO si ese mismo módulo ya tiene un campo \"Producto\" o \"Servicio\", marcar Cliente ahí lo reclasifica como Ventas (ver tipoModulo en roles.ts) y Cliente pasa a ser obligatorio, así que esta regla seguiría sin aplicar. En ese caso no hay forma de activarla sin antes quitarle el significado a ese campo Producto/Servicio.",
    // Bug real encontrado el 2026-12-23: se podía "Activar" esta plantilla en
    // cualquier Ventas/Compras (Delivery, Órdenes de servicio, Membresías...),
    // pero `validarCamposRegistro` (roles.ts) exige Cliente siempre que el rol
    // "cliente" esté presente en un módulo de ese tipo -- la condición de la
    // regla ("Cliente es \"\"") nunca podía llegar a evaluarse de verdad.
    // 2do hallazgo real, 2026-12-24 (testing de un negocio nuevo con Reservas/
    // citas, el ejemplo que el propio texto de arriba sugería): marcar
    // "Cliente" en un módulo que YA tiene un campo "Producto"/"Servicio" (ej.
    // Reservas trae "Servicio" con ese rol de fábrica) hace que tipoModulo()
    // lo reclasifique de "otro" a "ventas" (línea `cliente && (producto ||
    // monto) -> ventas`) -- Cliente pasa a ser obligatorio por ese mismo
    // cambio, y la plantilla sigue sin poder activarse. La pista de arriba
    // mandaba a esa trampa sin advertirlo; se agregó la advertencia en vez de
    // tocar tipoModulo() (reclasificar también afecta Reportes de ingresos,
    // cambio de alcance mucho mayor que esta plantilla puntual).
    aplicaA: (columnas, nombre) => {
      const cCliente = col(columnas, "cliente");
      if (!cCliente || cCliente.opcionesFijas?.length) return false;
      const obligatorios = camposObligatorios(tipoModulo(columnas.map((c) => c.rol), nombre));
      return !obligatorios.includes("cliente");
    },
    construir: (columnas, valor) => {
      const cCliente = col(columnas, "cliente");
      if (!cCliente) return null;
      return {
        activa: true, origen: "manual", evento: ["creacion", "modificacion"],
        condicion: { tipo: "campo", columnaKey: cCliente.key, operador: "es", valor: "" },
        accion: { tipo: "cambiar_estado", columnaKey: cCliente.key, valor },
      };
    },
    coincideCon: (r, columnas) => {
      const cCliente = col(columnas, "cliente");
      return !!cCliente && r.accion.tipo === "cambiar_estado" && r.accion.columnaKey === cCliente.key && r.condicion.tipo === "campo" && r.condicion.columnaKey === cCliente.key && r.condicion.valor === "";
    },
    extraerValor: (r) => (r.accion.tipo === "cambiar_estado" ? r.accion.valor : ""),
  },
  {
    clave: "seguimiento_automatico",
    especifica: false,
    icono: "👀",
    titulo: "Activar Seguimiento de clientes solo",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Cada registro nuevo activa el seguimiento de ese cliente (avisa si deja de comprar).",
    requisito:
      "Necesita un campo con significado \"Cliente\". Si tu módulo tiene un campo de cliente que no aparece acá, revisa que tenga ese significado marcado en \"Editar módulo y campos\" (algunas plantillas, como Reservas/citas, no lo traen así de fábrica).",
    aplicaA: (columnas) => !!col(columnas, "cliente"),
    construir: () => ({ activa: true, origen: "manual", evento: ["creacion"], condicion: { tipo: "siempre" }, accion: { tipo: "agregar_seguimiento" } }),
    coincideCon: (r) => r.accion.tipo === "agregar_seguimiento" && r.condicion.tipo === "siempre",
    extraerValor: () => "",
  },
  {
    clave: "stock_bajo",
    especifica: false,
    icono: "⚠️",
    titulo: "Avisarme cuando el Stock esté por agotarse",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Avisa cuando la Cantidad de un producto llega a su Stock mínimo.",
    requisito: "Este módulo debe ser de Stock, con un campo \"Stock mínimo\".",
    aplicaA: (columnas) => esStock(columnas) && !!col(columnas, "stock_minimo"),
    construir: (columnas) => {
      const cMin = col(columnas, "stock_minimo");
      if (!cMin) return null;
      return {
        activa: true, origen: "manual",
        condicion: { tipo: "campo", columnaKey: "cantidad", operador: "menor_igual", valor: "", compararColumnaKey: cMin.key },
        accion: { tipo: "notificacion_push", titulo: "Stock bajo", mensaje: "Un producto llegó a su stock mínimo" },
      };
    },
    coincideCon: (r, columnas) => {
      const cMin = col(columnas, "stock_minimo");
      return !!cMin && r.accion.tipo === "notificacion_push" && r.accion.titulo === "Stock bajo" && r.condicion.tipo === "campo" && r.condicion.columnaKey === "cantidad" && r.condicion.compararColumnaKey === cMin.key;
    },
    extraerValor: () => "",
    columnaFaltante: (columnas) => {
      if (!esStock(columnas) || col(columnas, "stock_minimo") || columnas.some((c) => c.key === "stock_minimo")) return null;
      return { columna: { key: "stock_minimo", label: "Stock mínimo", tipo: "numero", rol: "stock_minimo", sospechosa: false }, valorDefecto: 0 };
    },
  },
  {
    clave: "descontar_insumos_por_venta",
    especifica: false,
    icono: "🥘",
    titulo: "Descontar insumos de una receta por cada venta",
    tipoValor: "texto",
    valorPorDefecto: "Carne:0.2, Papa:0.3, Cebolla:0.1",
    descripcion: () => `Cada vez que se venda este producto, se descuenta del Stock enlazado lo que escribas acá (una fila por insumo, separadas por coma, "Insumo:cantidad por unidad vendida").`,
    requisito: "Este módulo debe ser de Ventas, con un Producto enlazado a un módulo de Stock.",
    aplicaA: (columnas, nombre) => {
      const tipo = tipoModulo(columnas.map((c) => c.rol), nombre);
      return tipo === "ventas" && !!columnas.find((c) => esRolProducto(c.rol))?.enlace;
    },
    construir: (columnas, valor) => ({
      activa: true, origen: "manual", evento: ["creacion", "modificacion", "eliminacion"],
      condicion: { tipo: "siempre" },
      accion: { tipo: "descontar_insumos", receta: valor },
    }),
    coincideCon: (r) => r.accion.tipo === "descontar_insumos",
    extraerValor: (r) => (r.accion.tipo === "descontar_insumos" ? r.accion.receta : ""),
  },
  {
    clave: "eliminar_si_negativo",
    especifica: false,
    icono: "🧹",
    titulo: "Borrar producto si su Cantidad queda negativa",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Elimina el producto del Stock si su Cantidad queda por debajo de 0 (dato inconsistente).",
    requisito: "Este módulo debe ser de Stock.",
    aplicaA: (columnas) => esStock(columnas),
    construir: () => ({
      activa: true, origen: "manual", evento: ["modificacion"],
      condicion: { tipo: "campo", columnaKey: "cantidad", operador: "menor", valor: "0" },
      accion: { tipo: "eliminar_registro" },
    }),
    coincideCon: (r) => r.accion.tipo === "eliminar_registro" && r.condicion.tipo === "campo" && r.condicion.columnaKey === "cantidad" && r.condicion.operador === "menor" && r.condicion.valor === "0",
    extraerValor: () => "",
  },

  // Recetas ESPECÍFICAS por rubro (a partir de acá): a diferencia de las de
  // arriba (que aplican a cualquier módulo con cierto rol de columna), estas
  // además exigen la CLAVE exacta de columna que solo trae esa plantilla de
  // fábrica (ej. "pedido" en Delivery, "trabajo" en Órdenes de servicio) --
  // así "aplicaA" nunca da falso positivo en otro rubro que casualmente tenga
  // Teléfono + Estado, y se mantienen separadas de las generales en la UI
  // (ver la sección propia en RecetasModulo.tsx).
  {
    clave: "avisar_obra_finalizada",
    especifica: true,
    icono: "🏗️",
    titulo: "Avisarme cuando una obra se marque Finalizada",
    tipoValor: "ninguno",
    valorPorDefecto: "",
    descripcion: () => "Te llega una notificación apenas el Estado de un proyecto pase a \"Finalizada\".",
    requisito: "Este módulo debe ser de Obras / proyectos (plantilla), con un Estado que incluya \"Finalizada\".",
    aplicaA: (columnas) => {
      const cEstado = col(columnas, "estado");
      return columnas.some((c) => c.key === "proyecto" && c.rol === "producto") && !!cEstado?.opcionesFijas?.includes("Finalizada");
    },
    construir: (columnas) => {
      const cEstado = col(columnas, "estado");
      if (!cEstado) return null;
      return {
        activa: true, origen: "manual",
        condicion: { tipo: "campo", columnaKey: cEstado.key, operador: "es", valor: "Finalizada" },
        accion: { tipo: "notificacion_push", titulo: "Obra finalizada", mensaje: "Un proyecto se marcó como Finalizada" },
      };
    },
    coincideCon: (r, columnas) => {
      const cEstado = col(columnas, "estado");
      return !!cEstado && r.accion.tipo === "notificacion_push" && r.accion.titulo === "Obra finalizada" && r.condicion.tipo === "campo" && r.condicion.columnaKey === cEstado.key && r.condicion.valor === "Finalizada";
    },
    extraerValor: () => "",
  },
];

// Acceso directo por clave -- lo usan los puntos del código que crean una
// plantilla SOLA, sin pasar por la UI (ver comentario de centralización
// arriba): enlazarStockAutomatico (api/datasets/crear, api/upload/auto) y
// las reglasSugeridas de plantillasModulo.ts.
export function plantillaPorClave(clave: string): PlantillaAutomatizacion {
  const r = PLANTILLAS_AUTOMATIZACION.find((x) => x.clave === clave);
  if (!r) throw new Error(`PlantillaAutomatizacion desconocida: ${clave}`);
  return r;
}

// Arma la nueva lista de reglas del módulo tras activar/actualizar/desactivar
// una plantilla -- centraliza también ESTA lógica (antes la hubiera repetido
// cada componente que quisiera aplicar una plantilla). `activar=false` solo
// apaga la regla existente (activa:false), no la borra -- coherente con
// cómo ya funciona el toggle "Activa" del editor avanzado.
export function aplicarPlantilla(reglasActuales: Regla[], plantilla: PlantillaAutomatizacion, columnas: Columna[], valor: string, activar: boolean): Regla[] {
  const existente = reglasActuales.find((r) => plantilla.coincideCon(r, columnas));
  if (!activar) {
    return existente ? reglasActuales.map((r) => (r.id === existente.id ? { ...r, activa: false } : r)) : reglasActuales;
  }
  const construida = plantilla.construir(columnas, valor);
  if (!construida) return reglasActuales;
  if (existente) {
    return reglasActuales.map((r) => (r.id === existente.id ? { ...construida, id: existente.id } : r));
  }
  return [...reglasActuales, { ...construida, id: crypto.randomUUID() }];
}
