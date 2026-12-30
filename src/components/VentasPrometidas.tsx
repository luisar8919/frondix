"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface Venta { datasetId: string; datasetNombre: string; recordId: string; producto: string | null; cliente: string | null; fecha: string | null }

// Ventas que se registraron sin stock/insumos suficientes ("venta prometida"
// / backorder) -- el flag lo pone ajustarStockDesdeRegistro (ver lib/stock.ts)
// solo, sin bloquear la venta. Esta tarjeta es la advertencia persistente:
// aparece en el dashboard mientras quede alguna sin resolver, igual que
// Cuentas por cobrar.
export default function VentasPrometidas() {
  const [ventas, setVentas] = useState<Venta[] | null>(null);
  const [resolviendo, setResolviendo] = useState<string | null>(null); // recordId

  function cargar() {
    fetch("/api/ventas-prometidas")
      .then((res) => res.json())
      .then((body) => setVentas(body.ventas ?? []))
      .catch(() => setVentas([]));
  }

  useEffect(cargar, []);

  async function resolver(v: Venta) {
    setResolviendo(v.recordId);
    await fetch("/api/ventas-prometidas", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ datasetId: v.datasetId, recordId: v.recordId }),
    });
    setResolviendo(null);
    cargar();
  }

  if (!ventas || ventas.length === 0) return null;

  return (
    <div className="tarjeta" style={{ marginBottom: 20 }}>
      <h3 style={{ margin: 0 }}>Ventas prometidas</h3>
      <p className="suave pequeno" style={{ margin: "4px 0 14px" }}>
        Se vendieron sin stock/insumos suficientes -- quedan en negativo hasta que compres de nuevo o entregues el pendiente.
      </p>
      {ventas.map((v) => (
        <div key={v.recordId} className="alerta alerta-aviso" style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 6 }}>
          <span>
            {v.producto ? <strong>{v.producto}</strong> : <span className="suave">Sin producto</span>} en <Link href={`/dashboard/${v.datasetId}`}>{v.datasetNombre}</Link>
            {v.cliente && <span className="suave"> · {v.cliente}</span>}
            {v.fecha && <span className="suave"> · {v.fecha}</span>}
          </span>
          <button type="button" className="btn btn-fantasma pequeno" style={{ padding: "2px 10px", whiteSpace: "nowrap" }} disabled={resolviendo === v.recordId} onClick={() => resolver(v)}>
            {resolviendo === v.recordId ? "Guardando..." : "Ya se entregó"}
          </button>
        </div>
      ))}
    </div>
  );
}
