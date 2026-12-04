"use client";

import { useState } from "react";
import PuntoDeVenta from "@/components/PuntoDeVenta";
import VentanillaAtencion from "@/components/VentanillaAtencion";

// Punto de Venta y Atención (Ventanilla) vivían bajo 2 botones separados en la
// barra -- confuso cuando el MISMO módulo de Ventas (con Delivery, ver
// plantillasModulo.ts) aplicaba a los 2 a la vez. Ahora es una sola pantalla
// con 2 pestañas; cada componente sigue siendo dueño de su propia carga de
// datos y lógica, sin reescribir ninguno de los dos.
export default function AtencionPanel() {
  const [pestana, setPestana] = useState<"vender" | "pedidos">("vender");

  return (
    <>
      <div className="no-imprimir" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          className={`btn ${pestana === "vender" ? "btn-primario" : "btn-secundario"}`}
          onClick={() => setPestana("vender")}
        >
          Vender
        </button>
        <button
          type="button"
          className={`btn ${pestana === "pedidos" ? "btn-primario" : "btn-secundario"}`}
          onClick={() => setPestana("pedidos")}
        >
          Pedidos y estados
        </button>
      </div>

      {pestana === "vender" ? <PuntoDeVenta /> : <VentanillaAtencion />}
    </>
  );
}
