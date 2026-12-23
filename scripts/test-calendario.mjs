// node scripts/test-calendario.mjs
import assert from "node:assert";
import { agruparPorDia } from "../src/lib/calendario.ts";

const filas = [
  // Instantes reales (ej. Punto de Venta): el día/hora que importan son los de Lima (UTC-5),
  // no los que vienen escritos en el string -- ver diaYHoraReal en lib/seguimiento.ts.
  { f: "2026-10-05T14:30:00.000Z", p: "Corte de cabello", c: "Ana", m: 35 }, // Lima: 05 09:30
  { f: "2026-10-05T09:00:00.000Z", p: "Manicure", c: "Lucía", m: 20 }, // Lima: 05 04:00
  { f: "2026-10-12", p: "Masaje", c: null, m: null }, // fecha pura (medianoche exacta) -> hora null
  { f: "2026-11-01T10:00:00.000Z", p: "Fuera de mes", c: null, m: null }, // otro mes, se ignora
  { f: null, p: "Sin fecha", c: null, m: null }, // sin fecha, se ignora
];

const porDia = agruparPorDia(filas, 2026, 10);

assert.strictEqual(porDia.size, 2, "solo 2 días con entradas en octubre");
const dia5 = porDia.get(5);
assert.strictEqual(dia5.length, 2);
// ordenado por hora: 04:00 (Lima) antes que 09:30 (Lima)
assert.strictEqual(dia5[0].hora, "04:00");
assert.strictEqual(dia5[0].producto, "Manicure");
assert.strictEqual(dia5[1].hora, "09:30");
assert.strictEqual(dia5[1].monto, 35);

const dia12 = porDia.get(12);
assert.strictEqual(dia12.length, 1);
assert.strictEqual(dia12[0].hora, null, "fecha sin hora (medianoche) no muestra hora");
assert.strictEqual(dia12[0].cliente, null);

assert.strictEqual(porDia.get(1), undefined, "noviembre no entra en el mes de octubre");

console.log("OK: test-calendario (todas las aserciones pasaron)");
