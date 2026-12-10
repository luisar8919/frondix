import type { Columna } from "./excel-parser";

// Datos de relleno GENÉRICOS (no sabe nada del rubro real) para que un módulo
// recién creado sin Excel no se vea vacío -- el usuario ve la plataforma
// funcionando (reportes, Punto de Venta, etc.) antes de cargar sus datos
// reales, y borra/edita estas filas de muestra cuando quiera.
const NOMBRES = ["María López", "Carlos Ruiz", "Ana Torres", "Jorge Paredes", "Lucía Flores", "Miguel Castro"];
const PRODUCTOS = ["Producto A", "Producto B", "Servicio Premium", "Paquete Básico", "Plan Estándar"];
const PROVEEDORES = ["Distribuidora Andina", "Comercial del Sur", "Importadora Lima", "Proveedor Central"];
const CATEGORIAS = ["General", "Promoción", "Temporada", "Básico"];
const UNIDADES = ["unidad", "kg", "litro", "caja"];

function azar<T>(lista: T[]): T {
  return lista[Math.floor(Math.random() * lista.length)];
}

// deltaDias negativo = pasado, positivo = futuro (coherente con fecha_vencimiento).
function fechaDesdeHoy(deltaDias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + deltaDias);
  return d.toISOString().slice(0, 10);
}

export function generarDatosMuestra(columnas: Columna[], cantidad = 6): Record<string, unknown>[] {
  return Array.from({ length: cantidad }, (_, i) => {
    const fila: Record<string, unknown> = {};
    for (const c of columnas) {
      if (c.opcionesFijas?.length) {
        fila[c.key] = azar(c.opcionesFijas);
        continue;
      }
      switch (c.rol) {
        case "cliente": fila[c.key] = azar(NOMBRES); break;
        case "proveedor": fila[c.key] = azar(PROVEEDORES); break;
        case "producto": fila[c.key] = azar(PRODUCTOS); break;
        case "categoria": fila[c.key] = azar(CATEGORIAS); break;
        case "unidad_medida": fila[c.key] = azar(UNIDADES); break;
        case "telefono": fila[c.key] = `9${Math.floor(10000000 + Math.random() * 90000000)}`; break;
        case "correo": fila[c.key] = `cliente${i + 1}@ejemplo.com`; break;
        case "direccion": fila[c.key] = `Av. Ejemplo ${100 + i}, Lima`; break;
        case "codigo": fila[c.key] = `SKU-${1000 + i}`; break;
        case "estado": fila[c.key] = "Activo"; break; // sin opcionesFijas propias, genérico
        case "fecha": fila[c.key] = fechaDesdeHoy(-Math.floor(Math.random() * 30)); break;
        case "fecha_vencimiento": fila[c.key] = fechaDesdeHoy(Math.floor(Math.random() * 30) + 1); break;
        case "monto": case "costo": case "precio": case "precio_mayorista": case "precio_minorista":
          fila[c.key] = Math.round((20 + Math.random() * 480) * 100) / 100;
          break;
        case "saldo_pendiente": case "descuento":
          fila[c.key] = Math.round(Math.random() * 50 * 100) / 100;
          break;
        case "cantidad": case "stock": fila[c.key] = Math.floor(Math.random() * 40) + 1; break;
        case "stock_minimo": fila[c.key] = Math.floor(Math.random() * 10) + 1; break;
        case "tipo_movimiento": fila[c.key] = azar(["Venta", "Compra"]); break;
        case "composicion": fila[c.key] = ""; break; // formato propio ("Insumo:cantidad"), no se inventa
        default:
          fila[c.key] = c.tipo === "numero" ? Math.floor(Math.random() * 100)
            : c.tipo === "fecha" ? fechaDesdeHoy(-Math.floor(Math.random() * 30))
              : `Ejemplo ${i + 1}`;
      }
    }
    return fila;
  });
}
