"use client";

import { useEffect, useState, use } from "react";

interface Seguimiento {
  empresaNombre: string;
  estado: string;
  fecha: string | null;
  horaSeparada: boolean;
  hora: string | null;
  servicio: string | null;
}

// Formatea Fecha como SOLO fecha, leyendo el día en UTC (no en la zona del
// navegador) -- la Fecha de un módulo con Hora aparte se guarda siempre a
// medianoche UTC exacta (ver DynamicForm.tsx), así que convertirla a hora
// local mostraría el día anterior en cualquier huso detrás de UTC (Lima
// incluida). Mismo criterio que el fix de diaLocalLima, pero acá al revés:
// en vez de convertir a Lima, se lee el día tal cual quedó guardado.
function formatearSoloFecha(iso: string): string {
  return new Date(iso).toLocaleDateString("es-PE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// Página pública de solo lectura -- sin sesión, para compartir el link con
// el cliente (por correo o a mano). Ver /api/seguimiento/[datasetId]/[recordId].
export default function SeguimientoPublico({ params }: { params: Promise<{ datasetId: string; recordId: string }> }) {
  const { datasetId, recordId } = use(params);
  const [datos, setDatos] = useState<Seguimiento | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/seguimiento/${datasetId}/${recordId}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) return setError(body.error ?? "No se pudo cargar el seguimiento");
        setDatos(body);
      })
      .catch(() => setError("No se pudo conectar con el servidor."));
  }, [datasetId, recordId]);

  return (
    <div className="contenedor" style={{ maxWidth: 480, margin: "0 auto", padding: "40px 16px", textAlign: "center" }}>
      {error && <p className="alerta alerta-error" role="alert">{error}</p>}
      {!datos && !error && <p className="suave">Cargando...</p>}

      {datos && (
        <>
          <p className="suave" style={{ marginBottom: 4 }}>{datos.empresaNombre}</p>
          <h1 style={{ marginTop: 0 }}>{datos.estado}</h1>
          {datos.servicio && <p className="suave">{datos.servicio}</p>}
          {datos.fecha && (
            <p className="suave pequeno">
              {datos.horaSeparada
                ? `${formatearSoloFecha(datos.fecha)}${datos.hora ? ` a las ${datos.hora}` : ""}`
                : new Date(datos.fecha).toLocaleString("es-PE")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
