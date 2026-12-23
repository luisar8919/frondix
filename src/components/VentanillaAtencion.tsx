"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import DynamicForm from "@/components/DynamicForm";
import CalendarioAgenda from "@/components/CalendarioAgenda";
import { normalizarTelefonoPE, diaLocalLima } from "@/lib/seguimiento";
import { tipoModulo, esRolProducto } from "@/lib/roles";
import type { Columna } from "@/lib/excel-parser";
import type { DatasetResumen } from "@/lib/enlaces";

const LIMITE_RECIENTES = 30;

// Ventanilla de atención al cliente: para negocios que NO son retail con
// stock (Reservas, Delivery, Alquileres, Órdenes de servicio, Membresías,
// Eventos...) -- el trabajo real de mostrador acá es 2 cosas: registrar una
// interacción nueva, y sobre todo, actualizar su Estado rápido (marcar una
// reserva "Atendida", un equipo "Devuelto") SIN tipear nada a mano (hoy la
// única forma es doble clic en la tabla, un <input> de texto libre que no
// sabe que esa columna tiene una lista cerrada de valores).
//
// Mismo principio que Punto de Venta (que sirve a cualquier Ventas+Stock sin
// importar qué vendas): esto sirve a cualquier módulo con un campo "Estado"
// de lista cerrada + un contacto real (cliente o teléfono), sin importar el
// rubro -- se arma solo a partir de las columnas reales (ver el filtro
// `tipo=atencion` en api/datasets/route.ts), nunca una pantalla por rubro.
//
// Reusa el mismo DynamicForm y los mismos endpoints de /api/records que ya
// usa la página normal de un módulo -- cero backend nuevo.
export default function VentanillaAtencion() {
  const [modulos, setModulos] = useState<{ id: string; nombre: string }[] | null>(null);
  const [datasetId, setDatasetId] = useState("");
  const [columnas, setColumnas] = useState<Columna[]>([]);
  const [otras, setOtras] = useState<DatasetResumen[]>([]);
  const [registros, setRegistros] = useState<{ id: string; data: Record<string, unknown> }[]>([]);
  const [opciones, setOpciones] = useState<Record<string, string[]>>({});
  const [precios, setPrecios] = useState<Record<string, Record<string, { general?: number; mayorista?: number; minorista?: number }>>>({});
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  // Día elegido en el calendario (ver CalendarioAgenda) -- el tablero de abajo
  // solo muestra lo de ESE día, no todo lo cargado. null = el módulo no tiene
  // columna Fecha (ningún calendario, tablero sin filtrar, igual que antes).
  const [diaElegido, setDiaElegido] = useState<string | null>(null);
  // Fecha elegida con "+ Agregar aquí" -- mismo mecanismo que
  // dashboard/[datasetId]/page.tsx, prellena el form "Registrar nuevo" de acá.
  const [fechaPrellenada, setFechaPrellenada] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/datasets?tipo=atencion")
      .then((res) => res.json())
      .then((body) => {
        const lista = (body.datasets ?? []) as { id: string; nombre: string }[];
        setModulos(lista);
        if (lista.length === 1) setDatasetId(lista[0].id);
      })
      .catch(() => setModulos([]));
  }, []);

  async function cargarOpciones(cols: Columna[]) {
    const entradas = await Promise.all(
      cols
        .filter((c) => c.enlace)
        .map(async (c) => {
          const res = await fetch(`/api/records/${c.enlace!.datasetId}/valores?columna=${c.enlace!.columnaKey}`);
          const body = res.ok ? await res.json() : { valores: [], precios: {} };
          return [c.key, body.valores as string[], body.precios as Record<string, { general?: number; mayorista?: number; minorista?: number }>] as const;
        })
    );
    setOpciones(Object.fromEntries(entradas.map(([k, valores]) => [k, valores])));
    setPrecios(Object.fromEntries(entradas.filter(([, , p]) => Object.keys(p ?? {}).length > 0).map(([k, , p]) => [k, p])));
  }

  useEffect(() => {
    if (!datasetId) return;
    setCargando(true);
    setError("");
    setAbierto(null);
    (async () => {
      const res = await fetch(`/api/records/${datasetId}?limite=${LIMITE_RECIENTES}`);
      const body = await res.json();
      if (!res.ok) { setError(body.error ?? "No se pudo cargar el módulo"); setCargando(false); return; }
      setColumnas(body.dataset.columnas);
      setOtras(body.otras ?? []);
      setRegistros(body.records ?? []);
      cargarOpciones(body.dataset.columnas);
      setDiaElegido(null);
      setFechaPrellenada(null);
      setCargando(false);
    })();
  }, [datasetId]);

  const cEstado = columnas.find((c) => c.rol === "estado" && (c.opcionesFijas?.length ?? 0) > 0);
  const cFecha = columnas.find((c) => c.rol === "fecha" && c.tipo === "fecha");
  // Mismo criterio que CalendarioAgenda.tsx: con columna "hora" aparte, Fecha
  // es fecha pura (siempre medianoche UTC exacta) y su día no se convierte de
  // huso horario -- sin esa columna (ej. Ventas con la Fecha real del Punto de
  // Venta), sí se convierte a hora de Lima.
  const esFechaPura = columnas.some((c) => c.key === "hora" && c.tipo === "texto");
  const cNombre = columnas.find((c) => c.rol === "cliente") ?? columnas.find((c) => esRolProducto(c.rol));
  const cTelefono = columnas.find((c) => c.rol === "telefono");
  // Un módulo de Ventas (con Estado) ya se registra desde la pestaña "Vender"
  // (Punto de Venta) -- acá el formulario "Registrar nuevo" sobra. Reservas/
  // Alquileres/Órdenes de servicio/etc. no tienen una pantalla de "Vender"
  // propia, así que siguen igual que siempre.
  const esModuloDeVentas = columnas.length > 0 && tipoModulo(columnas.map((c) => c.rol)) === "ventas";
  // Un Ventas CON columna Dirección (ver COLUMNAS_DELIVERY_VENTAS) es retail
  // que a veces también hace delivery -- ahí el tablero es SOLO de
  // seguimiento de entrega (mover de columna = cambiar el estado de entrega,
  // no tiene sentido para una venta sin delivery), y solo se filtran las
  // marcadas como delivery. Un Ventas de SERVICIOS sin Dirección (ej.
  // Membresías, Alquileres: cada venta ES el servicio completo, no hay
  // "entrega" aparte) muestra TODOS sus registros -- bug real reportado
  // ("Activa (0)" se quedaba en 0 porque el filtro de delivery excluía
  // cualquier venta que no fuera, de hecho, un pedido con reparto).
  const esDeliveryVentas = columnas.some((c) => c.rol === "direccion");
  // Si el módulo tiene Fecha y hay un día elegido en el calendario, el tablero
  // de Estados muestra TODO lo de ese día (venta programada o no, delivery o
  // no) -- elegir un día a propósito YA es el filtro, el de delivery (pensado
  // para no ensuciar la lista general con ventas de mostrador que no
  // necesitan seguimiento) deja de aplicar. Nota: solo mira entre los últimos
  // LIMITE_RECIENTES registros cargados, mismo límite que ya tenía esta
  // pantalla -- un día viejo con mucha actividad posterior puede quedar fuera.
  const registrosDelDia = cFecha && diaElegido
    ? registros.filter((r) => {
        const v = r.data[cFecha.key];
        if (!v) return false;
        const d = new Date(String(v));
        if (isNaN(d.getTime())) return false;
        return (esFechaPura ? d.toISOString().slice(0, 10) : diaLocalLima(d)) === diaElegido;
      })
    : null;
  const registrosTablero =
    registrosDelDia ?? (esModuloDeVentas && esDeliveryVentas ? registros.filter((r) => r.data._es_delivery === true) : registros);

  const etiquetasEnlace = Object.fromEntries(
    columnas
      .filter((c) => c.enlace)
      .map((c) => {
        const destino = otras.find((d) => d.id === c.enlace!.datasetId);
        const col = destino?.columnas.find((x) => x.key === c.enlace!.columnaKey);
        return [c.key, destino ? `${destino.nombre} > ${col?.label ?? c.enlace!.columnaKey}` : "otro módulo"];
      })
  );

  async function agregar(valores: Record<string, unknown>): Promise<string | null> {
    const res = await fetch(`/api/records/${datasetId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(valores),
    });
    const body = await res.json();
    if (!res.ok) return body.error ?? "No se pudo registrar";
    setRegistros((rs) => [body.record, ...rs].slice(0, LIMITE_RECIENTES));
    cargarOpciones(columnas);
    setFechaPrellenada(null);
    return null;
  }

  async function cambiarEstado(registroId: string, valor: string) {
    if (!cEstado) return;
    const registro = registros.find((r) => r.id === registroId);
    if (!registro) return;
    setCambiando(registroId);
    // El PATCH reemplaza TODO el `data` con lo que se mande (no lo mezcla
    // solo), mismo motivo por el que guardarCelda en la página del dataset
    // arma `{...r.data, [key]: valor}` antes de mandarlo -- sin esto, cambiar
    // el estado borraba el resto de los campos del registro.
    const res = await fetch(`/api/records/${datasetId}/${registroId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: { ...registro.data, [cEstado.key]: valor } }),
    });
    const body = await res.json();
    setCambiando(null);
    if (!res.ok) return;
    setRegistros((rs) => rs.map((r) => (r.id === registroId ? { ...r, data: body.record.data } : r)));
    setAbierto(null);
  }

  if (modulos === null) return <p className="suave">Cargando...</p>;

  if (modulos.length === 0) {
    return (
      <div className="tarjeta vacio">
        <h2 style={{ fontSize: 22 }}>Todavía no tienes un módulo para Atención</h2>
        <p className="suave">
          Esto es para negocios con Reservas, Delivery, Alquileres, Órdenes de servicio, Membresías, Eventos... --
          cualquier módulo con un campo &quot;Estado&quot; y el contacto de tu cliente. Créalo desde &quot;+ Agregar módulo&quot;.
        </p>
        <Link href="/dashboard/modulos/nuevo" className="btn btn-primario">Agregar módulo</Link>
      </div>
    );
  }

  return (
    <>
      <div className="panel-cabecera">
        <div>
          <h1>Atención</h1>
          <p className="suave">Registra una interacción nueva y actualiza su estado en un toque.</p>
        </div>
        {modulos.length > 1 && (
          <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
            <option value="" disabled>Elige un módulo...</option>
            {modulos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        )}
      </div>

      {error && <p className="alerta alerta-error" role="alert">{error}</p>}
      {cargando && <p className="suave">Cargando...</p>}

      {!cargando && !error && datasetId && (
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
          {!esModuloDeVentas && (
            <details className="tarjeta plegable" style={{ flex: "1 1 320px" }} open>
              <summary>Registrar nuevo</summary>
              <div className="plegable-cuerpo">
                <DynamicForm
                  key={fechaPrellenada ?? "sin-fecha"}
                  columnas={columnas}
                  opciones={opciones}
                  etiquetasEnlace={etiquetasEnlace}
                  precios={precios}
                  inicial={fechaPrellenada && cFecha ? { [cFecha.key]: fechaPrellenada } : undefined}
                  onSubmit={agregar}
                  textoBoton="Registrar"
                />
              </div>
            </details>
          )}

          {cFecha && (
            <div style={{ flex: "1 1 320px" }}>
              <CalendarioAgenda
                columnas={columnas}
                registros={registros}
                onDiaElegido={setDiaElegido}
                onElegirFecha={!esModuloDeVentas ? (fecha) => setFechaPrellenada(fecha) : undefined}
              />
            </div>
          )}

          {cEstado ? (
            <div style={{ flex: "2 1 420px" }}>
              <p className="suave pequeno" style={{ margin: "0 0 10px" }}>
                {diaElegido
                  ? `Mostrando solo ${new Date(diaElegido + "T00:00:00").toLocaleDateString("es-PE", { day: "numeric", month: "long" })}.`
                  : "Mostrando todo lo reciente."}
              </p>
              {esModuloDeVentas && esDeliveryVentas && !diaElegido && (
                <p className="suave pequeno" style={{ margin: "0 0 10px" }}>
                  Solo se muestran acá las ventas pedidas por delivery. Mueve una tarjeta para actualizar su estado de entrega.
                </p>
              )}
              {(!esModuloDeVentas || !esDeliveryVentas || diaElegido) && (
                <p className="suave pequeno" style={{ margin: "0 0 10px" }}>
                  Mueve una tarjeta para actualizar su estado.
                </p>
              )}
              <TableroEstado
                columnas={cEstado.opcionesFijas ?? []}
                registros={registrosTablero}
                claveEstado={cEstado.key}
                cNombre={cNombre}
                cTelefono={cTelefono}
                abierto={abierto}
                setAbierto={setAbierto}
                cambiando={cambiando}
                cambiarEstado={cambiarEstado}
              />
            </div>
          ) : (
            <div className="tarjeta" style={{ flex: "2 1 420px" }}>
              <h3 style={{ marginTop: 0 }}>Recientes</h3>
              {registros.length === 0 && <p className="suave pequeno">Todavía no hay nada registrado.</p>}
              {registros.map((r) => (
                <p key={r.id} style={{ borderBottom: "1px solid var(--linea)", padding: "10px 0", margin: 0 }}>
                  {String(r.data[cNombre?.key ?? ""] ?? "(sin nombre)")}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// Tablero por Estado (una columna por cada valor fijo, como el Pipeline de
// Clientes en Seguimiento, pero aplicado a los registros de ESTE módulo) --
// reemplaza la lista plana de "Recientes": de un vistazo se ve cuánto hay en
// cada paso, no solo el último que se tocó. Mover de columna: arrastre con
// Pointer Events (mouse Y dedo, misma API nativa para los dos -- ver
// Pipeline.tsx, mismo mecanismo) además del botón "Mover a..." de siempre
// (se deja como alternativa para quien prefiera no arrastrar).
function TableroEstado({
  columnas,
  registros,
  claveEstado,
  cNombre,
  cTelefono,
  abierto,
  setAbierto,
  cambiando,
  cambiarEstado,
}: {
  columnas: string[];
  registros: { id: string; data: Record<string, unknown> }[];
  claveEstado: string;
  cNombre?: Columna;
  cTelefono?: Columna;
  abierto: string | null;
  setAbierto: (id: string | null) => void;
  cambiando: string | null;
  cambiarEstado: (registroId: string, valor: string) => void;
}) {
  // Un registro con un valor que ya no está en la lista de opciones (se borró
  // esa opción después de usarla) no debe desaparecer del tablero -- se junta
  // en una columna aparte al final, nunca se pierde de vista.
  const valoresConocidos = new Set(columnas);
  const sinColumna = registros.filter((r) => !valoresConocidos.has(String(r.data[claveEstado] ?? "")));
  const grupos = [
    ...columnas.map((valor) => ({ valor, lista: registros.filter((r) => String(r.data[claveEstado] ?? "") === valor) })),
    ...(sinColumna.length > 0 ? [{ valor: "(Sin estado)", lista: sinColumna }] : []),
  ];

  // x/y es la posición actual del dedo/cursor; dx/dy el punto donde lo agarró
  // dentro de la tarjeta, para que no "salte" al centro al empezar a arrastrar.
  const [arrastre, setArrastre] = useState<{ registro: { id: string; data: Record<string, unknown> }; valorActual: string; x: number; y: number; dx: number; dy: number } | null>(null);
  const [columnaSobre, setColumnaSobre] = useState<string | null>(null);

  function iniciarArrastre(e: React.PointerEvent<HTMLDivElement>, r: { id: string; data: Record<string, unknown> }, valorActual: string) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Ya se está guardando el traslado anterior de ESTE pedido -- no arrancar
    // un arrastre nuevo hasta que el servidor confirme, para que el usuario no
    // lo siga moviendo mientras todavía está en el aire.
    if (cambiando === r.id) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setArrastre({ registro: r, valorActual, x: e.clientX, y: e.clientY, dx: e.clientX - rect.left, dy: e.clientY - rect.top });
  }

  function columnaBajoPuntero(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-columna]");
    return el?.dataset.columna ?? null;
  }

  function moverArrastre(e: React.PointerEvent<HTMLDivElement>) {
    if (!arrastre) return;
    setArrastre((a) => a && { ...a, x: e.clientX, y: e.clientY });
    setColumnaSobre(columnaBajoPuntero(e.clientX, e.clientY));
  }

  function soltarArrastre(e: React.PointerEvent<HTMLDivElement>) {
    if (!arrastre) return;
    const destino = columnaBajoPuntero(e.clientX, e.clientY);
    const { registro, valorActual } = arrastre;
    setArrastre(null);
    setColumnaSobre(null);
    if (destino && destino !== valorActual && destino !== "(Sin estado)") cambiarEstado(registro.id, destino);
  }

  return (
    <div style={{ flex: "2 1 420px", display: "grid", gridTemplateColumns: `repeat(${grupos.length}, minmax(200px, 1fr))`, gap: 10, overflowX: "auto" }}>
      {grupos.map((g) => (
        <div
          key={g.valor}
          data-columna={g.valor}
          className="tarjeta"
          style={{
            padding: 12,
            outline: columnaSobre === g.valor ? "2px solid var(--verde-500)" : undefined,
            outlineOffset: -2,
            transition: "outline-color 0.1s",
          }}
        >
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>{g.valor} ({g.lista.length})</h3>
          {g.lista.length === 0 && <p className="suave pequeno">Vacío.</p>}
          {g.lista.map((r) => {
            const nombre = String(r.data[cNombre?.key ?? ""] ?? "(sin nombre)");
            const wa = cTelefono ? normalizarTelefonoPE(r.data[cTelefono.key]) : null;
            const seEstaArrastrando = arrastre?.registro.id === r.id;
            const seEstaGuardando = cambiando === r.id;
            return (
              <div
                key={r.id}
                className="tarjeta"
                onPointerDown={(e) => iniciarArrastre(e, r, g.valor)}
                onPointerMove={moverArrastre}
                onPointerUp={soltarArrastre}
                onPointerCancel={() => { setArrastre(null); setColumnaSobre(null); }}
                style={{
                  position: "relative",
                  padding: 10,
                  marginBottom: 8,
                  cursor: seEstaGuardando ? "wait" : "grab",
                  touchAction: "none", // si no, el dedo hace scroll de la página en vez de arrastrar
                  userSelect: "none",
                  opacity: seEstaArrastrando ? 0.3 : seEstaGuardando ? 0.6 : 1,
                }}
              >
                {seEstaGuardando && (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      background: "rgba(255,255,255,0.7)",
                      borderRadius: "inherit",
                    }}
                  >
                    <span className="spinner" />
                    <span className="suave pequeno">Guardando...</span>
                  </div>
                )}
                <strong style={{ fontSize: 14 }}>{nombre}</strong>
                {wa && (
                  <p style={{ margin: "4px 0 0" }}>
                    <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="btn btn-fantasma" style={{ padding: "2px 8px", fontSize: 12 }}>
                      WhatsApp
                    </a>
                  </p>
                )}
                <div style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secundario"
                    style={{ padding: "2px 8px", fontSize: 12 }}
                    onClick={() => setAbierto(abierto === r.id ? null : r.id)}
                  >
                    Mover a...
                  </button>
                  {abierto === r.id && (
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
                      {columnas.filter((v) => v !== g.valor).map((v) => (
                        <button
                          key={v}
                          type="button"
                          className="btn btn-primario"
                          style={{ padding: "2px 8px", fontSize: 12 }}
                          disabled={cambiando === r.id}
                          onClick={() => cambiarEstado(r.id, v)}
                        >
                          {cambiando === r.id ? "..." : v}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}

      {arrastre && (
        <div
          className="tarjeta"
          style={{
            position: "fixed",
            top: arrastre.y - arrastre.dy,
            left: arrastre.x - arrastre.dx,
            width: 200,
            padding: 10,
            pointerEvents: "none",
            zIndex: 1000,
            boxShadow: "var(--sombra)",
            opacity: 0.95,
          }}
        >
          <strong style={{ fontSize: 14 }}>{String(arrastre.registro.data[cNombre?.key ?? ""] ?? "(sin nombre)")}</strong>
        </div>
      )}
    </div>
  );
}
