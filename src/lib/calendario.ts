import { diaYHoraReal } from "./seguimiento.ts";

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

// Entradas del mes (anio, mes 1-12), agrupadas por día (1-31), ordenadas por hora.
// Mismo criterio que CalendarioAgenda.tsx/VentanillaAtencion.tsx (ver diaYHoraReal en
// lib/seguimiento.ts): medianoche UTC exacta = fecha pura, se lee el día tal cual, sin
// hora -- cualquier otra hora es un instante real (hoy solo el Punto de Venta la
// escribe) y se convierte a hora de Lima, tanto el día como la hora mostrada.
export function agruparPorDia(filas: FilaCalendario[], anio: number, mes: number): Map<number, EntradaDia[]> {
  const resultado = new Map<number, EntradaDia[]>();
  for (const fila of filas) {
    if (typeof fila.f !== "string") continue;
    const d = new Date(fila.f);
    if (isNaN(d.getTime())) continue;
    const { dia: claveDia, hora } = diaYHoraReal(d);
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
