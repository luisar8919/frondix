// Chequeo de sugerirRoles: node scripts/test-roles.mjs
// Importa el .ts real (Node 22.18+/24 quita los tipos solo), sin duplicar la lógica.
import assert from "node:assert";
import { sugerirRoles, estructuraConfusa, tipoModulo, camposObligatorios, admiteNegativos, validarCamposRegistro } from "../src/lib/roles.ts";

// Ventas del Excel real
const ventas = sugerirRoles([
  { key: "juegos", label: "Juegos", tipo: "texto" },
  { key: "consola", label: "Consola", tipo: "texto" },
  { key: "venta", label: "Venta", tipo: "numero" },
  { key: "costo", label: "Costo", tipo: "numero" },
  { key: "ganancia", label: "Ganancia", tipo: "numero" },
  { key: "edad", label: "Edad", tipo: "texto" },
]);
assert.strictEqual(ventas.venta, "monto", "'Venta' numérica es el monto");
assert.strictEqual(ventas.juegos, "producto", "'Juegos' es el producto");
assert.strictEqual(ventas.costo, "costo", "'Costo' se reconoce como costo, no como monto");
assert.strictEqual(ventas.ganancia, undefined, "'Ganancia' (calculada) no se le asigna ningún rol");

// Caja del Excel real
const caja = sugerirRoles([
  { key: "concepto", label: "Concepto", tipo: "texto" },
  { key: "entrada", label: "Entrada", tipo: "numero" },
]);
assert.strictEqual(caja.entrada, "monto");
assert.strictEqual(caja.concepto, "producto");

// Con tildes, y "Teléfono del cliente" debe ir a telefono, no a cliente
const clientes = sugerirRoles([
  { key: "nombre", label: "Nombre", tipo: "texto" },
  { key: "telefono_del_cliente", label: "Teléfono del cliente", tipo: "texto" },
  { key: "fecha_de_compra", label: "Fecha de compra", tipo: "fecha" },
]);
assert.strictEqual(clientes.telefono_del_cliente, "telefono");
assert.strictEqual(clientes.nombre, "cliente");
assert.strictEqual(clientes.fecha_de_compra, "fecha");

// Stock mínimo no se confunde con Stock (cantidad actual)
const stock = sugerirRoles([
  { key: "producto", label: "Producto", tipo: "texto" },
  { key: "stock", label: "Stock", tipo: "numero" },
  { key: "stock_minimo", label: "Stock mínimo", tipo: "numero" },
]);
assert.strictEqual(stock.stock, "stock");
assert.strictEqual(stock.stock_minimo, "stock_minimo", "'Stock mínimo' no cae en el rol 'stock' genérico");

// RUC/DNI, dirección y correo: "del cliente" no debe caer en cliente (mismo
// criterio que telefono), ni correo en otro lado por el patrón ancho de cliente.
const contacto = sugerirRoles([
  { key: "nombre", label: "Nombre", tipo: "texto" },
  { key: "ruc_cliente", label: "RUC del cliente", tipo: "texto" },
  { key: "direccion_cliente", label: "Dirección del cliente", tipo: "texto" },
  { key: "correo", label: "Correo electrónico", tipo: "texto" },
  { key: "saldo", label: "Saldo pendiente", tipo: "numero" },
]);
assert.strictEqual(contacto.nombre, "cliente");
assert.strictEqual(contacto.ruc_cliente, "documento");
assert.strictEqual(contacto.direccion_cliente, "direccion");
assert.strictEqual(contacto.correo, "correo");
assert.strictEqual(contacto.saldo, "saldo_pendiente");
assert.strictEqual(admiteNegativos("saldo_pendiente"), false, "un saldo por cobrar no puede ser negativo");

// Catalogo: SKU, categoria, unidad de medida, precios por nivel y descuento --
// "Precio mayorista"/"Precio minorista" no deben caer en el rol "monto" genérico
// (su patrón incluye "precio").
const catalogo = sugerirRoles([
  { key: "codigo", label: "SKU", tipo: "texto" },
  { key: "categoria", label: "Categoría", tipo: "texto" },
  { key: "unidad", label: "Unidad de medida", tipo: "texto" },
  { key: "p_mayor", label: "Precio mayorista", tipo: "numero" },
  { key: "p_menor", label: "Precio minorista", tipo: "numero" },
  { key: "desc", label: "Descuento", tipo: "numero" },
  { key: "monto", label: "Monto", tipo: "numero" },
]);
assert.strictEqual(catalogo.codigo, "codigo");
assert.strictEqual(catalogo.categoria, "categoria");
assert.strictEqual(catalogo.unidad, "unidad_medida");
assert.strictEqual(catalogo.p_mayor, "precio_mayorista", "'Precio mayorista' no cae en monto genérico");
assert.strictEqual(catalogo.p_menor, "precio_minorista", "'Precio minorista' no cae en monto genérico");
assert.strictEqual(catalogo.desc, "descuento");
assert.strictEqual(catalogo.monto, "monto");
assert.strictEqual(admiteNegativos("precio_mayorista"), false);
assert.strictEqual(admiteNegativos("descuento"), false);

// Bug real visto en vivo (Ferretería): una hoja de Stock con columna "Precio"
// (lo que cuesta un producto, no una venta) ya NO debe caer en "monto" --
// cae en el rol "precio" propio, y sin "cliente" tipoModulo() da "otro",
// no "ventas" (antes exigía un Cliente que ese Excel nunca tuvo).
const stockConPrecio = sugerirRoles([
  { key: "producto", label: "Producto", tipo: "texto" },
  { key: "precio", label: "Precio", tipo: "numero" },
  { key: "stock", label: "Stock", tipo: "numero" },
]);
assert.strictEqual(stockConPrecio.precio, "precio", "'Precio' bare no debe caer en monto genérico");
assert.strictEqual(
  tipoModulo(Object.values(stockConPrecio)),
  "otro",
  "Producto+Precio+Stock (sin Cliente) no debe clasificarse como Ventas"
);
// Una Venta real con "Cliente" sigue clasificando bien aunque use "Precio"
// como nombre de columna (el Cliente ya es señal suficiente de que es venta).
const ventaConPrecio = sugerirRoles([
  { key: "cliente", label: "Cliente", tipo: "texto" },
  { key: "producto", label: "Producto", tipo: "texto" },
  { key: "precio", label: "Precio", tipo: "numero" },
]);
assert.strictEqual(tipoModulo(Object.values(ventaConPrecio)), "ventas");

// Compras: "proveedor" se reconoce, y no se cruza con cliente aunque ambos
// patrones incluyan "nombre" (proveedor va primero en las reglas)
const compras = sugerirRoles([
  { key: "nombre_del_proveedor", label: "Nombre del proveedor", tipo: "texto" },
  { key: "monto", label: "Monto", tipo: "numero" },
]);
assert.strictEqual(compras.nombre_del_proveedor, "proveedor");

// Una fecha guardada como texto no se marca como fecha (el usuario la elige a mano)
const fechaTexto = sugerirRoles([{ key: "fecha", label: "Fecha", tipo: "texto" }]);
assert.strictEqual(fechaTexto.fecha, undefined);

// Máximo una columna por rol
const dobles = sugerirRoles([
  { key: "venta", label: "Venta", tipo: "numero" },
  { key: "total", label: "Total", tipo: "numero" },
]);
assert.strictEqual(Object.values(dobles).filter((r) => r === "monto").length, 1);

// --- estructuraConfusa: cuándo ofrecer la sugerencia por IA ---
assert.strictEqual(estructuraConfusa([]), false, "sin columnas no hay nada que sugerir");
assert.strictEqual(
  estructuraConfusa([{ rol: "cliente", sospechosa: false }, { rol: null, sospechosa: false }]),
  false,
  "con al menos un rol reconocido, no es confusa"
);
assert.strictEqual(
  estructuraConfusa([{ rol: null, sospechosa: false }, { rol: null, sospechosa: false }]),
  true,
  "ningún rol reconocido = confusa"
);
assert.strictEqual(
  estructuraConfusa([
    { rol: "cliente", sospechosa: false },
    { rol: null, sospechosa: true },
    { rol: null, sospechosa: true },
    { rol: null, sospechosa: true },
  ]),
  true,
  "más del 40% de columnas sospechosas = confusa, aunque haya un rol"
);

// --- tipoModulo: a qué pestaña (Compras/Ventas) cae un módulo ---
assert.strictEqual(tipoModulo(["proveedor", "monto"]), "compras", "proveedor manda, aunque haya monto");
assert.strictEqual(tipoModulo(["cliente", "producto"]), "ventas");
assert.strictEqual(tipoModulo(["producto", "monto"]), "ventas", "producto+monto sin cliente ni proveedor, igual es venta");
assert.strictEqual(tipoModulo(["producto"]), "otro", "solo producto, sin monto ni cliente, no alcanza");
assert.strictEqual(tipoModulo([null, "", "telefono"]), "otro");

// --- camposObligatorios / admiteNegativos ---
assert.deepStrictEqual(camposObligatorios("ventas"), ["monto", "producto", "cliente"]);
assert.deepStrictEqual(camposObligatorios("compras"), ["monto", "producto", "proveedor"]);
assert.deepStrictEqual(camposObligatorios("otro"), []);
assert.strictEqual(admiteNegativos("monto"), false);
assert.strictEqual(admiteNegativos("costo"), false);
assert.strictEqual(admiteNegativos("cantidad"), false);
assert.strictEqual(admiteNegativos("gastos"), false);
assert.strictEqual(admiteNegativos("stock"), true, "el stock SI puede quedar negativo (venta antes de registrar la compra)");
assert.strictEqual(admiteNegativos(null), true);

// --- validarCamposRegistro: mismas reglas, del lado del servidor ---
const columnasVenta = [
  { key: "p", label: "Producto", rol: "producto", tipo: "texto" },
  { key: "m", label: "Monto", rol: "monto", tipo: "numero" },
  { key: "c", label: "Cliente", rol: "cliente", tipo: "texto" },
];
assert.strictEqual(validarCamposRegistro(columnasVenta, { p: "Zelda", m: 50, c: "Ana" }), null, "todo completo, pasa");
assert.ok(validarCamposRegistro(columnasVenta, { p: "Zelda", m: 50, c: "" })?.includes("Cliente"), "cliente vacio, falla con el nombre del campo");
assert.ok(validarCamposRegistro(columnasVenta, { p: "Zelda", m: -10, c: "Ana" })?.includes("negativo"), "monto negativo, falla");
assert.strictEqual(validarCamposRegistro(columnasVenta, { p: "Zelda", m: 0, c: "Ana" }), null, "monto en 0 no es negativo, pasa");

const columnasOtro = [{ key: "x", label: "Lo que sea", rol: null, tipo: "texto" }];
assert.strictEqual(validarCamposRegistro(columnasOtro, { x: "" }), null, "una tabla sin clasificar (ni venta ni compra) no obliga nada");

console.log("OK: test-roles (todas las aserciones pasaron)");
