import { fechaUTC, diaLocalLima, horaLocalLima } from "./seguimiento.ts";

// Agrupa filas con fecha por día del mes -- lo que necesita cualquier vista tipo
// calendario (reservas, citas, lo que tenga una columna de Fecha). Funciones puras,
// sin base de datos, para poder probarlas.
export interface FilaCalendario {
  f?: string | null; // fecha (puede traer hora, ej. "2026-10-05T14:30:00.000Z")
  p?: string | null; // producto/servicio
  c?: string | null; // cliente
  m?: string | number | null; // monto
}

export interface EntradaDia {
  hora: string | null; // "HH:mm" si la fecha traía hora distinta de medianoche
  producto: string | null;
  cliente: string | null;
  monto: number | null;
}

function aNumero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// "2026-10-05T14:30:00.000Z" -> "14:30"; null si es medianoche (sin hora real) o no hay fecha.
// Fecha pura (columna "hora" aparte, ej. Reservas): siempre medianoche UTC exacta,
// así que el día/hora se leen tal cual del string, sin convertir de huso.
function horaDeFechaPura(iso: string): string | null {
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return null;
  return m[1] === "00" && m[2] === "00" ? null : `${m[1]}:${m[2]}`;
}

// Entradas del mes (anio, mes 1-12), agrupadas por día (1-31), ordenadas por hora.
// `esFechaPura`: mismo criterio que CalendarioAgenda.tsx/VentanillaAtencion.tsx --
// sin columna "hora" aparte (ej. Ventas con la Fecha real del Punto de Venta), el
// día/hora reales se obtienen convirtiendo el instante a hora de Lima en vez de
// leer los componentes UTC crudos (que podían archivar una venta de la noche en
// el día siguiente, o mostrar la hora UTC en vez de la hora real).
export function agruparPorDia(filas: FilaCalendario[], anio: number, mes: number, esFechaPura: boolean): Map<number, EntradaDia[]> {
  const resultado = new Map<number, EntradaDia[]>();
  for (const fila of filas) {
    if (typeof fila.f !== "string") continue;

    let claveDia: string; // "YYYY-MM-DD"
    let hora: string | null;
    if (esFechaPura) {
      const ms = fechaUTC(fila.f);
      if (ms === null) continue;
      claveDia = new Date(ms).toISOString().slice(0, 10);
      hora = horaDeFechaPura(fila.f);
    } else {
      const d = new Date(fila.f);
      if (isNaN(d.getTime())) continue;
      claveDia = diaLocalLima(d);
      hora = horaLocalLima(d);
    }
    const [y, m2, dia] = claveDia.split("-").map(Number);
    if (y !== anio || m2 !== mes) continue;

    const lista = resultado.get(dia) ?? [];
    lista.push({
      hora,
      producto: fila.p?.toString().trim() || null,
      cliente: fila.c?.toString().trim() || null,
      monto: aNumero(fila.m),
    });
    resultado.set(dia, lista);
  }
  for (const lista of resultado.values()) {
    lista.sort((a, b) => (a.hora ?? "").localeCompare(b.hora ?? ""));
  }
  return resultado;
}
