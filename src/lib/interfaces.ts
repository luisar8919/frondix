import { tipoModulo, esInterfazAtencion } from "./roles";
import type { Columna } from "./excel-parser";

// Fuente única de verdad de qué "interfaces" especializadas existen y qué las
// hace aplicar estructuralmente -- agregar una nueva a futuro es sumar una
// entrada acá, nunca tocar BarraPanel/la página de Configuración > Interfaces.
//
// Punto de Venta y Atención (Ventanilla) vivían como 2 entradas separadas
// (2 botones en la barra, 2 rutas) -- se unificaron en una sola pantalla con
// pestañas (ver AtencionPanel.tsx) porque para un mismo módulo de Ventas con
// Delivery (ver plantillasModulo.ts) las 2 aplicaban a la vez y mostraban el
// MISMO dataset duplicado bajo 2 botones distintos.
export interface DefInterfaz {
  key: string;
  label: string;
  href: string;
  aplica: (datasets: { nombre: string; columnas: Columna[] }[]) => boolean;
  // Mostrado en Configuración > Interfaces cuando `aplica` da false, para
  // explicar qué le falta al negocio para que aparezca.
  noAplicaTexto: string;
}

export const INTERFACES_DISPONIBLES: DefInterfaz[] = [
  {
    key: "atencion",
    label: "Atención",
    href: "/dashboard/ventanilla",
    aplica: (datasets) =>
      datasets.some((d) => tipoModulo(d.columnas.map((c) => c.rol), d.nombre) === "ventas" || esInterfazAtencion(d.columnas)),
    noAplicaTexto: "Necesitas un módulo de Ventas, o uno con Estado (lista cerrada) y Cliente o Teléfono, por ejemplo Reservas.",
  },
];

// Las que de verdad hay que mostrar: aplican estructuralmente Y no fueron
// apagadas a mano en Configuración > Interfaces (empresas.interfaces_desactivadas).
export function interfacesVisibles(
  datasets: { nombre: string; columnas: Columna[] }[],
  desactivadas: string[]
): { key: string; label: string; href: string }[] {
  return INTERFACES_DISPONIBLES.filter((i) => i.aplica(datasets) && !desactivadas.includes(i.key)).map((i) => ({
    key: i.key,
    label: i.label,
    href: i.href,
  }));
}
