"use client";

import { useState } from "react";

// Botón "Fabricación" dentro de un Menú/receta: descuenta insumos y suma
// stock de producto terminado en un solo paso (ver fabricarProducto en
// lib/stock.ts). Mismo estilo de bloque plegable que KardexProducto.tsx.
export default function FabricarProducto({ datasetId, productos, onFabricado }: { datasetId: string; productos: string[]; onFabricado?: () => void }) {
  const [producto, setProducto] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");

  if (productos.length === 0) return null;

  async function fabricar() {
    setError("");
    setExito("");
    const cantidadNum = Number(cantidad);
    if (!producto || !(cantidadNum > 0)) return setError("Elige un producto y una cantidad válida.");

    setGuardando(true);
    try {
      const res = await fetch(`/api/records/${datasetId}/fabricar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ producto, cantidad: cantidadNum }),
      });
      const body = await res.json();
      if (!res.ok) { setError(body.error ?? "No se pudo fabricar"); return; }
      setExito(`Se fabricaron ${cantidadNum} de "${producto}".`);
      setCantidad("");
      onFabricado?.();
    } catch {
      setError("No se pudo conectar con el servidor.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <details className="tarjeta plegable" style={{ marginBottom: 20 }}>
      <summary>Fabricación</summary>
      <div className="plegable-cuerpo">
        <p className="ayuda">Descuenta los insumos de la receta y suma la cantidad fabricada al Stock para venta enlazado.</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="campo" style={{ maxWidth: 320 }}>
            <label htmlFor="fabricar-producto">Producto</label>
            <select id="fabricar-producto" value={producto} onChange={(e) => setProducto(e.target.value)}>
              <option value="">Elige un producto...</option>
              {productos.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="campo" style={{ maxWidth: 140 }}>
            <label htmlFor="fabricar-cantidad">Cantidad a fabricar</label>
            <input id="fabricar-cantidad" type="number" min="0" step="any" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primario" disabled={guardando} onClick={fabricar}>
            {guardando ? "Fabricando..." : "Fabricar"}
          </button>
        </div>
        {error && <p className="alerta alerta-error pequeno" role="alert" style={{ marginTop: 10 }}>{error}</p>}
        {exito && <p className="alerta alerta-ok pequeno" style={{ marginTop: 10 }}>{exito}</p>}
      </div>
    </details>
  );
}
