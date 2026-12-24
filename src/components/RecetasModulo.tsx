"use client";

import { useState } from "react";
import Link from "next/link";
import type { Columna } from "@/lib/excel-parser";
import type { Regla } from "@/lib/reglas";
import { PLANTILLAS_AUTOMATIZACION, aplicarPlantilla, type PlantillaAutomatizacion } from "@/lib/recetas";
import { enviarConfirmando } from "@/lib/confirmar";

// Mismo shape que ReglasModulo.tsx/dashboard/reglas/page.tsx (duplicado a
// propósito, igual que ahí -- no hay un módulo de tipos compartido para esto
// todavía). Lo arma /api/reglas/route.ts (infoAjustarStock) verificando DE
// VERDAD que el Producto enlazado apunte a un Stock o Menú real -- a
// diferencia de `aplicaA` de ajustar_stock en recetas.ts, que solo mira si
// HAY un enlace, sin importar a qué apunta.
interface AjustarStockInfo {
  tipoModulo: "ventas" | "compras" | "otro";
  stockNombre: string;
  cantidadLabel: string | null;
}

// Galería del "Catálogo de automatizaciones" (antes "Recetas"): reglas
// pre-armadas en lenguaje simple (ícono + frase + a lo sumo un valor), para
// quien no quiere ver Campo/Operador/Acción -- ver el comentario largo en
// recetas.ts. Se muestra ARRIBA de ReglasModulo (que queda como "modo
// avanzado", ya colapsado por defecto) en /dashboard/reglas.
// Guarda con el mismo PUT /api/datasets/[id] que ya usa ReglasModulo; avisa
// al padre (`onGuardado`) para que ambos componentes del mismo módulo queden
// sincronizados con la fila real (ver comentario en la page).
export default function RecetasModulo({
  datasetId,
  nombre,
  columnas,
  reglas,
  ajustarStockInfo,
  onGuardado,
  onColumnasActualizadas,
}: {
  datasetId: string;
  nombre: string;
  columnas: Columna[];
  reglas: Regla[];
  // null = el Producto de este módulo (si tiene) no está enlazado a un Stock
  // ni a un Menú real -- ver interfaz de arriba. Bug real encontrado el
  // 2026-12-24 (testing de un negocio nuevo, Delivery con su Producto
  // enlazado al catálogo "Servicios" que se crea solo): sin este chequeo, la
  // tarjeta de "Ajustar Stock automáticamente" se podía "Activar" igual, y la
  // regla quedaba activa para siempre sin ajustar ningún Stock real (mismo
  // enlace que ya usa "Condicionales" -- ReglasModulo.tsx -- para esto mismo).
  ajustarStockInfo: AjustarStockInfo | null;
  onGuardado: (reglas: Regla[]) => void;
  // Solo se llama cuando "Activar" agregó un campo que faltaba (columnaFaltante,
  // ver recetas.ts) -- el padre debe refrescar su copia de `columnas` para que
  // ReglasModulo y el resto de la pantalla vean el campo nuevo sin recargar.
  onColumnasActualizadas?: (columnas: Columna[]) => void;
}) {
  const [borradores, setBorradores] = useState<Record<string, string>>({});
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string; verStock?: boolean } | null>(null);

  async function aplicar(rc: PlantillaAutomatizacion, activar: boolean) {
    setOcupada(rc.clave);
    setMensaje(null);
    const existente = reglas.find((r) => rc.coincideCon(r, columnas));
    const valor = borradores[rc.clave] ?? (existente ? rc.extraerValor(existente) : rc.valorPorDefecto);
    const nuevas = aplicarPlantilla(reglas, rc, columnas, valor, activar);
    const r = await enviarConfirmando(`/api/datasets/${datasetId}`, "PUT", { reglas: nuevas });
    setOcupada(null);
    if (r.cancelado) return;
    if (!r.ok) return setMensaje({ tipo: "error", texto: r.body.error ?? "No se pudo guardar" });
    onGuardado(r.body.reglas ?? nuevas);
  }

  // Activa una plantilla que hoy no aplica SOLO porque le falta un campo que
  // se puede agregar solo (rc.columnaFaltante) -- en 2 pasos:
  // 1) agrega la columna SIN key (el PUT la trata como campo nuevo y le
  //    genera una key real, igual que "Editar tabla y campos" -- mandarle acá
  //    la key fija de recetas.ts la rechaza, esa ruta solo acepta keys que ya
  //    existan en la tabla, es la misma que usa el editor manual de campos).
  // 2) con la key real ya conocida (viene en la respuesta), arma y activa la
  //    regla + rellena las filas existentes con el valor por defecto
  //    (rellenar_campo_nuevo), en un segundo PUT.
  async function activarConCampoFaltante(rc: PlantillaAutomatizacion) {
    const info = rc.columnaFaltante?.(columnas, nombre);
    if (!info) return;
    setOcupada(rc.clave);
    setMensaje(null);
    const { key: _keyIgnorada, ...propuestaNueva } = info.columna;
    const r1 = await enviarConfirmando(`/api/datasets/${datasetId}`, "PUT", { columnas: [...columnas, propuestaNueva] });
    if (r1.cancelado) return setOcupada(null);
    if (!r1.ok) { setOcupada(null); return setMensaje({ tipo: "error", texto: r1.body.error ?? "No se pudo agregar el campo" }); }
    const nuevasColumnas: Columna[] = r1.body.columnas;
    const colNueva = nuevasColumnas.find((c) => !columnas.some((viejo) => viejo.key === c.key));
    if (!colNueva) { setOcupada(null); return setMensaje({ tipo: "error", texto: "No se encontró el campo recién creado" }); }

    const valor = borradores[rc.clave] ?? rc.valorPorDefecto;
    const nuevasReglas = aplicarPlantilla(reglas, rc, nuevasColumnas, valor, true);
    const r2 = await enviarConfirmando(`/api/datasets/${datasetId}`, "PUT", {
      reglas: nuevasReglas,
      rellenarCampo: { key: colNueva.key, valor: info.valorDefecto },
    });
    setOcupada(null);
    if (r2.cancelado) return;
    if (!r2.ok) return setMensaje({ tipo: "error", texto: r2.body.error ?? "No se pudo activar la automatización" });
    onColumnasActualizadas?.(nuevasColumnas);
    onGuardado(r2.body.reglas ?? nuevasReglas);
    setMensaje({
      tipo: "ok",
      texto: `Se activó "${rc.titulo}". Se agregó el campo "${colNueva.label}" (con ${info.valorDefecto === "" ? "vacío" : `"${info.valorDefecto}"`} por defecto en los registros existentes).`,
      verStock: rc.clave === "stock_bajo",
    });
  }

  // Específicas: solo tiene sentido mostrarlas si de verdad aplican a este
  // módulo (son docenas en potencia, una por rubro -- listarlas apagadas acá
  // sería puro ruido, a diferencia de las generales). Separadas en su propia
  // tarjeta para que no se mezclen visualmente con las generales.
  const especificasQueAplican = PLANTILLAS_AUTOMATIZACION.filter((rc) => rc.especifica && rc.aplicaA(columnas, nombre));
  const generales = PLANTILLAS_AUTOMATIZACION.filter((rc) => !rc.especifica);

  function tarjetaReceta(rc: PlantillaAutomatizacion) {
    // "ajustar_stock" es la única plantilla cuyo `aplicaA` (recetas.ts, por
    // diseño cliente-only: solo ve las columnas de ESTE módulo) no puede
    // verificar a qué apunta el enlace -- acá sí tenemos ese dato real
    // (ajustarStockInfo, calculado en el servidor), así que pisa el `aplica`
    // genérico para esta tarjeta puntual. El resto de plantillas no se toca.
    const aplica = rc.clave === "ajustar_stock" ? !!ajustarStockInfo : rc.aplicaA(columnas, nombre);
    const existente = aplica ? reglas.find((r) => rc.coincideCon(r, columnas)) : undefined;
    const activa = !!existente?.activa;
    const valorActual = borradores[rc.clave] ?? (existente ? rc.extraerValor(existente) : rc.valorPorDefecto);
    const opciones = rc.opcionesValor?.(columnas) ?? null;
    const trabajando = ocupada === rc.clave;
    const campoFaltante = !aplica ? rc.columnaFaltante?.(columnas, nombre) : null;

    return (
      <div
        key={rc.clave}
        style={{
          border: `1px solid ${activa ? "var(--verde-200)" : "var(--linea)"}`,
          background: activa ? "var(--verde-50)" : "var(--papel)",
          borderRadius: 10,
          padding: 16,
          opacity: aplica ? 1 : 0.55,
        }}
      >
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 22, lineHeight: 1 }}>{rc.icono}</span>
          <strong style={{ flex: 1 }}>{rc.titulo}</strong>
          {activa && <span className="insignia">Activa</span>}
        </div>

        <p className="suave pequeno" style={{ margin: "8px 0 10px" }}>{rc.descripcion(valorActual || rc.valorPorDefecto)}</p>

        {!aplica ? (
          campoFaltante ? (
            <>
              <p className="suave pequeno" style={{ margin: "0 0 10px" }}>
                Le falta el campo &quot;{campoFaltante.columna.label}&quot; -- lo podemos agregar solo.
              </p>
              <button type="button" className="btn btn-primario" disabled={trabajando} onClick={() => activarConCampoFaltante(rc)}>
                {trabajando ? "Activando..." : "Activar (agrega el campo)"}
              </button>
            </>
          ) : (
            <p className="suave pequeno" style={{ fontStyle: "italic", margin: "0 0 10px" }}>No disponible: {rc.requisito}</p>
          )
        ) : (
          <>
            {rc.tipoValor !== "ninguno" && (
              opciones?.length ? (
                <select
                  aria-label={rc.titulo}
                  value={valorActual}
                  onChange={(e) => setBorradores((b) => ({ ...b, [rc.clave]: e.target.value }))}
                  style={{ width: "100%", marginBottom: 10 }}
                >
                  {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  aria-label={rc.titulo}
                  type={rc.tipoValor === "numero" ? "number" : "text"}
                  value={valorActual}
                  onChange={(e) => setBorradores((b) => ({ ...b, [rc.clave]: e.target.value }))}
                  style={{ width: "100%", marginBottom: 10 }}
                />
              )
            )}

            <div style={{ display: "flex", gap: 8 }}>
              {activa ? (
                <>
                  {rc.tipoValor !== "ninguno" && (
                    <button type="button" className="btn btn-secundario" disabled={trabajando} onClick={() => aplicar(rc, true)}>
                      Actualizar
                    </button>
                  )}
                  <button type="button" className="btn btn-fantasma" disabled={trabajando} onClick={() => aplicar(rc, false)}>
                    Desactivar
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-primario" disabled={trabajando} onClick={() => aplicar(rc, true)}>
                  {trabajando ? "Activando..." : "Activar"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <>
      {especificasQueAplican.length > 0 && (
        <div className="tarjeta" style={{ marginBottom: 20 }}>
          <h3 style={{ margin: "0 0 4px" }}>Específicas de tu rubro</h3>
          <p className="suave pequeno" style={{ marginTop: 0 }}>
            Detectadas según la estructura de este módulo -- separadas de las generales de abajo.
          </p>
          <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))", marginTop: 14 }}>
            {especificasQueAplican.map(tarjetaReceta)}
          </div>
        </div>
      )}

      <div className="tarjeta" style={{ marginBottom: 20 }}>
        <h3 style={{ margin: "0 0 4px" }}>{nombre}</h3>
        <p className="suave pequeno" style={{ marginTop: 0 }}>
          Automatizaciones generales -- las que este módulo todavía no puede usar aparecen apagadas, con lo que les falta.
        </p>

        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))", marginTop: 14 }}>
          {generales.map(tarjetaReceta)}
        </div>

        {mensaje && (
          <p className={`alerta ${mensaje.tipo === "ok" ? "alerta-ok" : "alerta-error"}`} role="status" style={{ marginTop: 14 }}>
            {mensaje.texto}
            {mensaje.verStock && (
              <>
                {" "}
                <Link href={`/dashboard/${datasetId}`}>Ir a Stock para editar el stock mínimo real de cada producto.</Link>
              </>
            )}
          </p>
        )}
      </div>
    </>
  );
}
