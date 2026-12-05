"use client";

import { useEffect, useState } from "react";
import PuntoDeVenta from "@/components/PuntoDeVenta";
import VentanillaAtencion from "@/components/VentanillaAtencion";

// Punto de Venta y Atención (Ventanilla) vivían bajo 2 botones separados en la
// barra -- confuso cuando el MISMO módulo de Ventas (con Delivery, ver
// plantillasModulo.ts) aplicaba a los 2 a la vez. Ahora es una sola pantalla
// con 2 pestañas; cada componente sigue siendo dueño de su propia carga de
// datos y lógica, sin reescribir ninguno de los dos.
export default function AtencionPanel() {
  // null = el usuario todavía no eligió a mano -- se usa `pestanaDefault`
  // hasta que toque una pestaña, recién ahí queda fija en lo que haya elegido.
  const [pestana, setPestana] = useState<"vender" | "pedidos" | null>(null);
  // "Vender" (grilla de productos) solo tiene sentido para un mostrador real;
  // un negocio de Reservas/Delivery/Alquileres entra de una a "Pedidos y
  // estados" (el formulario con todos los campos + el tablero), que es lo que
  // de verdad necesita llenar -- se decide una sola vez, mirando si hay algún
  // módulo de tipo "atención" (mismo filtro que ya usa VentanillaAtencion).
  const [pestanaDefault, setPestanaDefault] = useState<"vender" | "pedidos">("vender");

  useEffect(() => {
    fetch("/api/datasets?tipo=atencion")
      .then((res) => res.json())
      .then((body) => setPestanaDefault((body.datasets ?? []).length > 0 ? "pedidos" : "vender"))
      .catch(() => {});
  }, []);

  const pestanaActiva = pestana ?? pestanaDefault;

  return (
    <>
      <div className="no-imprimir" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          className={`btn ${pestanaActiva === "vender" ? "btn-primario" : "btn-secundario"}`}
          onClick={() => setPestana("vender")}
        >
          Vender
        </button>
        <button
          type="button"
          className={`btn ${pestanaActiva === "pedidos" ? "btn-primario" : "btn-secundario"}`}
          onClick={() => setPestana("pedidos")}
        >
          Pedidos y estados
        </button>
      </div>

      {pestanaActiva === "vender" ? <PuntoDeVenta /> : <VentanillaAtencion />}
    </>
  );
}
