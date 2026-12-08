"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Columna, TipoColumna } from "@/lib/excel-parser";
import { ROLES, tipoModulo, type RolColumna } from "@/lib/roles";
import { enviarConfirmando } from "@/lib/confirmar";
import { MONEDAS } from "@/lib/moneda";

interface Fila {
  key?: string; // sin key = campo nuevo
  label: string;
  tipo: TipoColumna;
  rol: RolColumna | "";
  // lista cerrada de valores para un campo tipo:"texto" (ver Columna.opcionesFijas) --
  // se puede editar en un campo YA EXISTENTE (a diferencia de tipo/rol), porque no
  // cambia la forma del dato guardado.
  opcionesFijas?: string[];
  // Ver Columna.confirmarInsumos en excel-parser.ts -- solo aplica a rol "composicion".
  confirmarInsumos?: boolean;
}

// Cambiar el nombre de la tabla, agregar/quitar/renombrar campos y eliminar la tabla.
// Los avisos sobre enlaces con otras tablas los devuelve el servidor (ver
// enviarConfirmando). Las reglas (condición -> acción) de este módulo NO viven
// acá -- tienen su propia pantalla, /dashboard/reglas (ver ReglasModulo.tsx):
// estaban escondidas adentro de este desplegable y nadie las encontraba.
export default function EditarTabla({
  datasetId,
  nombre,
  columnas,
  incluyeIgv,
  moneda,
  usaMesas,
  onGuardado,
}: {
  datasetId: string;
  nombre: string;
  columnas: Columna[];
  incluyeIgv: boolean;
  moneda: string;
  usaMesas: boolean;
  onGuardado: () => Promise<void>;
}) {
  const router = useRouter();
  const desdeColumnas = () =>
    columnas.map((c) => ({ key: c.key, label: c.label, tipo: c.tipo, rol: (c.rol ?? "") as Fila["rol"], opcionesFijas: c.opcionesFijas ?? undefined, confirmarInsumos: c.confirmarInsumos ?? undefined }));
  const [nombreTabla, setNombreTabla] = useState(nombre);
  const [filas, setFilas] = useState<Fila[]>(desdeColumnas);
  const [incluyeIgvLocal, setIncluyeIgvLocal] = useState(incluyeIgv);
  const [monedaLocal, setMonedaLocal] = useState(moneda);
  const [usaMesasLocal, setUsaMesasLocal] = useState(usaMesas);
  // Borrador de texto crudo del input de opciones mientras se tipea (separadas por
  // coma) -- se parsea a array recién al salir del campo. Si se parseara en cada
  // tecla, una coma+espacio recién tipeada desaparecía del campo apenas se filtraban
  // los segmentos vacíos, un parpadeo molesto para el usuario.
  const [opcionesBorrador, setOpcionesBorrador] = useState<Record<number, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);

  const cambiar = (i: number, parche: Partial<Fila>) => setFilas((f) => f.map((x, j) => (j === i ? { ...x, ...parche } : x)));
  const hayCampoMapeado = filas.some((f) => f.rol !== "");
  // "Usar mesas" solo tiene sentido en un módulo de Ventas (es la pestaña
  // "Vender" de Atención) -- ni se muestra en Compras/Stock/otro tipo de módulo.
  const esVentas = tipoModulo(columnas.map((c) => c.rol), nombre) === "ventas";

  async function guardar() {
    setOcupado(true);
    setMensaje(null);
    const r = await enviarConfirmando(`/api/datasets/${datasetId}`, "PUT", {
      nombre: nombreTabla,
      columnas: filas.map((f) => ({ ...f, rol: f.rol || null })),
      incluyeIgv: incluyeIgvLocal,
      moneda: monedaLocal,
      usaMesas: usaMesasLocal,
    });
    setOcupado(false);
    if (r.cancelado) return;
    if (!r.ok) return setMensaje({ tipo: "error", texto: r.body.error ?? "No se pudieron guardar los cambios" });
    setMensaje({ tipo: "ok", texto: "Cambios guardados." });
    await onGuardado();
    setFilas(r.body.columnas.map((c: Columna) => ({ key: c.key, label: c.label, tipo: c.tipo, rol: c.rol ?? "", opcionesFijas: c.opcionesFijas ?? undefined, confirmarInsumos: c.confirmarInsumos ?? undefined })));
    setOpcionesBorrador({});
  }

  async function eliminar() {
    setOcupado(true);
    setMensaje(null);
    const r = await enviarConfirmando(`/api/datasets/${datasetId}`, "DELETE");
    if (r.ok) {
      // Mismo motivo que upload/page.tsx: la barra (desplegable "Módulos") la
      // calcula el layout del servidor y Next.js no la vuelve a correr en una
      // navegación de cliente -- sin esto, el módulo borrado seguía apareciendo
      // ahí hasta recargar la página a mano.
      router.refresh();
      return router.push("/dashboard");
    }
    setOcupado(false);
    if (!r.cancelado) setMensaje({ tipo: "error", texto: r.body.error ?? "No se pudo eliminar el módulo" });
  }

  return (
    <details className="tarjeta plegable">
      <summary>Editar módulo y campos</summary>
      <div className="plegable-cuerpo">
        <div className="campo">
          <label htmlFor="nombre-tabla">Nombre del módulo</label>
          <input id="nombre-tabla" value={nombreTabla} onChange={(e) => setNombreTabla(e.target.value)} maxLength={120} />
        </div>

        <div className="campo campo-check">
          <label>
            <input type="checkbox" checked={incluyeIgvLocal} onChange={(e) => setIncluyeIgvLocal(e.target.checked)} />{" "}
            Los montos de venta de este módulo ya incluyen IGV (18%)
          </label>
          <p className="ayuda">Lo usa el reporte de flujo de caja para calcular el IGV y la ganancia neta correctamente. Si no sabes, déjalo sin marcar.</p>
        </div>

        <div className="campo" style={{ maxWidth: 220 }}>
          <label htmlFor="moneda-tabla">Moneda de este módulo</label>
          <select id="moneda-tabla" value={monedaLocal} onChange={(e) => setMonedaLocal(e.target.value)}>
            {MONEDAS.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
          </select>
          <p className="ayuda">No convierte entre monedas: si combinás módulos en soles y en dólares, los totales que suman varios módulos juntos (Balance, Cuentas por cobrar/pagar, Valorización) asumen que todo es la misma moneda.</p>
        </div>

        {esVentas && (
          <div className="campo campo-check">
            <label>
              <input type="checkbox" checked={usaMesasLocal} onChange={(e) => setUsaMesasLocal(e.target.checked)} />{" "}
              Atiendo mesas, sillas o turnos en paralelo (restaurante, peluquería, spa, cancha...)
            </label>
            <p className="ayuda">Activa la opción "Usar mesas" en la pestaña Vender de Atención -- varios carritos/clientes abiertos a la vez. Sin esto, la mayoría de negocios (bodega, tienda, delivery) no la necesita.</p>
          </div>
        )}

        <p className="suave pequeno">
          Puedes renombrar campos, cambiar qué significan, agregar campos nuevos o quitar los que no uses. Si un campo está
          enlazado con otro módulo, te avisamos antes de tocarlo.
        </p>

        {filas.map((f, i) => (
          <div key={f.key ?? `nuevo-${i}`} style={{ marginBottom: 10 }}>
            <div className="fila-columna" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1.2fr) auto" }}>
              <input aria-label={`Nombre del campo ${i + 1}`} value={f.label} maxLength={60} onChange={(e) => cambiar(i, { label: e.target.value })} />
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {!f.key && (
                  <select
                    aria-label="Tipo del campo nuevo"
                    value={f.tipo}
                    onChange={(e) => {
                      const tipo = e.target.value as TipoColumna;
                      // Si el campo nuevo es de tipo Fecha y no eligió otro significado, se lo sugerimos:
                      // es la causa más común de que Seguimiento no reconozca una tabla.
                      cambiar(i, { tipo, rol: tipo === "fecha" && !f.rol ? "fecha" : f.rol });
                    }}
                  >
                    <option value="texto">Texto</option>
                    <option value="numero">Número</option>
                    <option value="fecha">Fecha</option>
                  </select>
                )}
                <select aria-label={`Qué significa ${f.label || "el campo"}`} value={f.rol} onChange={(e) => cambiar(i, { rol: e.target.value as Fila["rol"] })}>
                  <option value="">Sin significado especial</option>
                  {ROLES.map((r) => <option key={r.valor} value={r.valor}>{r.etiqueta}</option>)}
                </select>
              </div>
              <button type="button" className="btn btn-fantasma" onClick={() => setFilas((x) => x.filter((_, j) => j !== i))} disabled={filas.length === 1}>
                Quitar
              </button>
            </div>
            {f.tipo === "texto" && (
              <input
                aria-label={`Opciones fijas de ${f.label || "este campo"}`}
                placeholder="Opciones separadas por coma (ej. Pendiente, En proceso, Cancelado) -- vacío = texto libre"
                value={opcionesBorrador[i] ?? (f.opcionesFijas ?? []).join(", ")}
                onChange={(e) => setOpcionesBorrador((b) => ({ ...b, [i]: e.target.value }))}
                onBlur={(e) => {
                  cambiar(i, { opcionesFijas: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) });
                  setOpcionesBorrador((b) => { const n = { ...b }; delete n[i]; return n; });
                }}
                style={{ marginTop: 6, fontSize: 13 }}
              />
            )}
            {f.rol === "composicion" && (
              <label className="pequeno" style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 6 }}>
                <input
                  type="checkbox"
                  checked={!!f.confirmarInsumos}
                  onChange={(e) => cambiar(i, { confirmarInsumos: e.target.checked })}
                />
                Pedir confirmar/editar los insumos de cada venta antes de descontarlos (en vez de usar la receta siempre fija) -- útil si la cantidad real varía de una vez a otra (ej. un taller mecánico)
              </label>
            )}
          </div>
        ))}

        <button type="button" className="btn btn-secundario" style={{ marginTop: 12 }} onClick={() => setFilas((f) => [...f, { label: "", tipo: "texto", rol: "" }])}>
          + Agregar campo
        </button>

        {hayCampoMapeado && (
          <p className="ayuda" style={{ marginTop: 14 }}>
            Armá reglas sobre los campos de este módulo (ej. "Cancelado" no cuenta como ingreso) en{" "}
            <Link href="/dashboard/reglas">Reglas</Link>.
          </p>
        )}

        {mensaje && (
          <p className={`alerta ${mensaje.tipo === "ok" ? "alerta-ok" : "alerta-error"}`} role="status" style={{ marginTop: 14 }}>
            {mensaje.texto}
          </p>
        )}

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
          <button type="button" className="btn btn-primario" onClick={guardar} disabled={ocupado}>
            {ocupado ? "Guardando..." : "Guardar cambios"}
          </button>
          <button type="button" className="btn btn-fantasma" onClick={eliminar} disabled={ocupado} style={{ color: "var(--error)" }}>
            Eliminar módulo
          </button>
        </div>
        <p className="ayuda">Solo el dueño o un administrador puede cambiar la estructura o eliminar módulos.</p>
      </div>
    </details>
  );
}
