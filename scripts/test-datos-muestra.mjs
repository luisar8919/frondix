// Chequeo de generarDatosMuestra: node scripts/test-datos-muestra.mjs
import assert from "node:assert";
import { generarDatosMuestra } from "../src/lib/datosMuestra.ts";

const columnas = [
  { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
  { key: "plan", label: "Plan", tipo: "texto", rol: "producto", sospechosa: false },
  { key: "monto_mensual", label: "Monto mensual", tipo: "numero", rol: "monto", sospechosa: false },
  { key: "fecha", label: "Fecha", tipo: "fecha", rol: "fecha", sospechosa: false },
  { key: "fecha_vencimiento", label: "Fecha de vencimiento", tipo: "fecha", rol: "fecha_vencimiento", sospechosa: false },
  { key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false, opcionesFijas: ["Activa", "Vencida", "Cancelada"] },
  { key: "nota", label: "Nota", tipo: "texto", rol: null, sospechosa: false },
];

const filas = generarDatosMuestra(columnas, 6);
assert.strictEqual(filas.length, 6);

for (const f of filas) {
  assert.strictEqual(typeof f.cliente, "string");
  assert.ok(f.cliente.length > 0);
  assert.strictEqual(typeof f.plan, "string");
  assert.strictEqual(typeof f.monto_mensual, "number");
  assert.ok(f.monto_mensual > 0);
  assert.match(f.fecha, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(f.fecha_vencimiento, /^\d{4}-\d{2}-\d{2}$/);
  // Fecha de vencimiento siempre después de hoy, nunca ya vencida de muestra.
  assert.ok(f.fecha_vencimiento > new Date().toISOString().slice(0, 10));
  // opcionesFijas manda sobre cualquier regla por rol.
  assert.ok(["Activa", "Vencida", "Cancelada"].includes(f.estado));
  assert.strictEqual(typeof f.nota, "string");
}

// Sin opcionesFijas, el rol "estado" cae a un valor genérico fijo, no vacío.
const [sinOpciones] = generarDatosMuestra(
  [{ key: "estado", label: "Estado", tipo: "texto", rol: "estado", sospechosa: false }],
  1
);
assert.strictEqual(sinOpciones.estado, "Activo");

// composicion nunca se inventa (formato propio "Insumo:cantidad").
const [conComposicion] = generarDatosMuestra(
  [{ key: "composicion", label: "Composición", tipo: "texto", rol: "composicion", sospechosa: false }],
  1
);
assert.strictEqual(conComposicion.composicion, "");

console.log("OK: test-datos-muestra (todas las aserciones pasaron)");
