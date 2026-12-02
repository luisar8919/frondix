// Chequeo de "columnaFaltante" (recetas.ts): node scripts/test-recetas.mjs
import assert from "node:assert";
import { plantillaPorClave } from "../src/lib/recetas.ts";

// stock_bajo: módulo de Stock sin "stock_minimo" -> ofrece agregarlo en 0
const stockSinMinimo = [
  { key: "producto", label: "Producto", tipo: "texto", rol: "producto", sospechosa: false },
  { key: "cantidad", label: "Cantidad", tipo: "numero", rol: null, sospechosa: false },
];
const infoStock = plantillaPorClave("stock_bajo").columnaFaltante(stockSinMinimo, "Stock");
assert.ok(infoStock, "stock_bajo debe ofrecer agregar stock_minimo en un módulo de Stock");
assert.strictEqual(infoStock.columna.key, "stock_minimo");
assert.strictEqual(infoStock.valorDefecto, 0);

// stock_bajo: si ya tiene stock_minimo, no hay nada que agregar
const stockConMinimo = [...stockSinMinimo, { key: "stock_minimo", label: "Stock mínimo", tipo: "numero", rol: "stock_minimo", sospechosa: false }];
assert.strictEqual(plantillaPorClave("stock_bajo").columnaFaltante(stockConMinimo, "Stock"), null);

// stock_bajo: si NO es un módulo de Stock (ej. tiene "monto"), no se ofrece nada
const ventaCualquiera = [
  { key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false },
  { key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false },
];
assert.strictEqual(plantillaPorClave("stock_bajo").columnaFaltante(ventaCualquiera, "Ventas"), null);

// notificar_cliente_correo: sin columna "correo" -> la ofrece vacía
const sinCorreo = [{ key: "cliente", label: "Cliente", tipo: "texto", rol: "cliente", sospechosa: false }];
const infoCorreo = plantillaPorClave("notificar_cliente_correo").columnaFaltante(sinCorreo, "Ventas");
assert.ok(infoCorreo);
assert.strictEqual(infoCorreo.columna.rol, "correo");
assert.strictEqual(infoCorreo.valorDefecto, "");

// notificar_cliente_correo: ya con correo -> null
const conCorreo = [...sinCorreo, { key: "correo", label: "Correo", tipo: "texto", rol: "correo", sospechosa: false }];
assert.strictEqual(plantillaPorClave("notificar_cliente_correo").columnaFaltante(conCorreo, "Ventas"), null);

// excluir_cancelados: sin columna "estado" -> ofrece Activo/Cancelado
const sinEstado = [{ key: "monto", label: "Monto", tipo: "numero", rol: "monto", sospechosa: false }];
const infoEstado = plantillaPorClave("excluir_cancelados").columnaFaltante(sinEstado, "Ventas");
assert.ok(infoEstado);
assert.deepStrictEqual(infoEstado.columna.opcionesFijas, ["Activo", "Cancelado"]);
assert.strictEqual(infoEstado.valorDefecto, "Activo");

// excluir_cancelados: ya existe una columna "estado" (aunque sin lista cerrada)
// -> no se ofrece agregar, hay que editarla a mano (evita colisión de key)
const conEstadoLibre = [...sinEstado, { key: "estado", label: "Estado", tipo: "texto", rol: null, sospechosa: false }];
assert.strictEqual(plantillaPorClave("excluir_cancelados").columnaFaltante(conEstadoLibre, "Ventas"), null);

// A propósito SIN columnaFaltante (riesgo de reclasificar el módulo como
// "ventas" vía tipoModulo si ya tiene "producto"): cliente_por_defecto,
// seguimiento_automatico, aviso_registro_grande.
for (const clave of ["cliente_por_defecto", "seguimiento_automatico", "aviso_registro_grande"]) {
  assert.strictEqual(plantillaPorClave(clave).columnaFaltante, undefined, `${clave} no debe ofrecer auto-agregar campo`);
}

console.log("OK: test-recetas (todas las aserciones pasaron)");
