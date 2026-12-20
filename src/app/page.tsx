import Link from "next/link";
import Logo from "@/components/Logo";
import CalculadoraAhorro from "@/components/CalculadoraAhorro";
import AgendaReunion from "@/components/AgendaReunion";

const dolores = [
  { titulo: "Alguien más carga datos", texto: "y no sabes cómo evitar que te rompa una hoja o borre lo que ya estaba." },
  { titulo: "Se te pasó un seguimiento", texto: "porque nadie te avisó a tiempo de volver a escribirle a ese cliente." },
  { titulo: "Se rompió el archivo", texto: "la laptop falló o alguien lo sobrescribió, y meses de información desaparecieron." },
  { titulo: "Ya no encuentras nada", texto: "el Excel creció tanto que buscar un dato es recorrer la hoja sin fin." },
];

// Frondix ya emite factura/boleta electrónica real ante SUNAT (integración
// FactPro) -- dos públicos, cada uno llega a esa misma capacidad desde un
// punto distinto: el que hoy no factura nada, y el que ya factura en otro
// lado y puede migrar cuando quiera, sin perder lo que ya tiene en Frondix.
const publicos = [
  { icono: "🛍️", titulo: "¿Todavía no facturas cada venta?", texto: "Frondix ya emite facturas y boletas electrónicas válidas ante SUNAT, directo desde tu cuenta. Actívalo cuando quieras: mientras tanto, sigue funcionando igual de bien sin obligarte a facturar lo que hoy no facturas." },
  { icono: "🤝", titulo: "¿Ya facturas en otro sistema?", texto: "Puedes seguir usándolo sin problema, o migrar tu facturación a Frondix cuando te convenga, para tener ventas, compras, stock y comprobantes en un solo lugar." },
];

const pasos = [
  { titulo: "Sube tu Excel", texto: "El que ya usas, aunque esté desordenado. Si tiene varias hojas, las ordenamos por ti." },
  { titulo: "Confirma tus columnas", texto: "Detectamos producto, cliente, monto, fecha. Tú solo confirmas: toma un minuto." },
  { titulo: "Tu módulo se arma solo", texto: "Sin plantillas que llenar ni campos que inventar." },
  { titulo: "Enlaza tus módulos", texto: "Si vendes con stock, recetas o fabricas lo que vendes, conecta Ventas a Stock o a Recetas con un clic." },
  { titulo: "Tu ERP ya funciona", texto: "Formulario de carga, buscador y reportes, listos para usar." },
];

// Lo que diferencia a Frondix de "armar un Excel más bonito" -- estructuración
// automática primero (el punto fuerte real: ningún otro sistema arma el
// módulo solo a partir de un Excel desordenado), seguido de lo que ya
// funciona hoy en el producto y es vendible: stock que se ajusta solo,
// reportes listos para decidir, datos para SUNAT, multi-moneda y celular.
const diferenciadores = [
  { icono: "🔗", titulo: "Flexible a tu negocio", texto: "Enlaza Ventas directo a tu Stock, o a tus Recetas si fabricas lo que vendes. Tú decides cómo se descuenta cada venta, sin que nadie te imponga un solo modelo." },
  { icono: "🧩", titulo: "Se estructura solo", texto: "Subes tu Excel desordenado y Frondix detecta qué es cada columna (producto, cliente, monto, fecha) y arma el módulo. No hay plantillas que llenar ni campos que inventar." },
  { icono: "📦", titulo: "Stock que se ajusta solo", texto: "Cada venta o compra suma o descuenta stock automáticamente, con alertas cuando un producto está por acabarse." },
  { icono: "📊", titulo: "Visibilidad para decidir", texto: "Ganancia neta, productos más vendidos y flujo de caja, actualizados solos cada vez que registras algo." },
  { icono: "🧾", titulo: "Factura electrónica real", texto: "Emite facturas y boletas válidas ante SUNAT directo desde Frondix, sin pasarte a otro sistema ni volver a cargar tus datos a mano." },
  { icono: "🌎", titulo: "Para toda Latinoamérica", texto: "Soles, dólares, pesos mexicanos, colombianos, chilenos, argentinos, reales o euros: cada módulo con su propia moneda." },
  { icono: "📱", titulo: "Pensado para el celular", texto: "Tablas legibles desde el teléfono, no solo desde la computadora de la oficina." },
];

export default function Portada() {
  return (
    <>
      <header className="cabecera">
        <div className="contenedor cabecera-fila">
          <Logo />
          <nav className="acciones" aria-label="Principal">
            <Link href="/login" className="btn btn-fantasma">Ingresar</Link>
            <Link href="/signup" className="btn btn-primario">Probar gratis</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="contenedor hero">
          <div>
            <span className="eyebrow">Tu propio ERP, sin programar</span>
            <h1>Genera tu propio ERP en 5 pasos.</h1>
            <p className="entrada">
              Sin instalar nada y sin depender de un equipo de IT. Si sabes usar un Excel, ya sabes desplegar tu
              sistema de gestión completo, hoy mismo.
            </p>
            <p className="suave pequeno" style={{ marginTop: 10 }}>
              Desde revender productos de Amazon hasta llevar el stock de un restaurante: arma el ERP que tu negocio
              necesita, sin cursos ni manuales de 40 páginas.
            </p>
            <div className="hero-cta">
              <Link href="/signup" className="btn btn-primario btn-grande">Empieza ahora, es gratis</Link>
              <a href="#como-funciona" className="btn btn-secundario btn-grande">Ver los 5 pasos</a>
            </div>
            <p className="ayuda" style={{ marginTop: 14 }}>Gratis para empezar. Sin tarjeta.</p>
          </div>

          <div className="tarjeta tarjeta-elevada maqueta" aria-hidden="true">
            <div className="maqueta-barra"><span /><span /><span /></div>
            <div className="maqueta-cuerpo">
              {pasos.map((p, i) => {
                const hecho = i < 2;
                const activo = i === 2;
                return (
                  <div
                    key={p.titulo}
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: i < pasos.length - 1 ? "1px solid var(--linea)" : "none" }}
                  >
                    <span
                      className="paso-num"
                      style={{
                        width: 28,
                        height: 28,
                        fontSize: 13,
                        flex: "none",
                        background: hecho ? "var(--verde-600)" : activo ? "var(--sol-500)" : "var(--verde-100)",
                        color: hecho || activo ? "#fff" : "var(--verde-700)",
                      }}
                    >
                      {hecho ? "✓" : i + 1}
                    </span>
                    <span className={activo ? undefined : "suave"} style={{ fontSize: 14, fontWeight: activo ? 700 : 400 }}>{p.titulo}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="seccion contenedor">
          <div className="seccion-titulo">
            <span className="eyebrow">El problema</span>
            <h2>Tu Excel funciona perfecto, hasta el día que…</h2>
            <p>Si alguna de estas te suena, esto es para ti.</p>
          </div>
          <div className="dolor-lista">
            {dolores.map((d) => (
              <div key={d.titulo} className="dolor-item">
                <h3>{d.titulo}</h3>
                <p>{d.texto}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="seccion seccion-suave">
          <div className="contenedor">
            <div className="seccion-titulo seccion-titulo-centrado">
              <span className="eyebrow">Lo que te está costando</span>
              <h2>¿Cuánto te cuesta ordenar tu Excel hoy?</h2>
              <p>Compara con lo que le pagarías a alguien para hacerlo a mano.</p>
            </div>
            <CalculadoraAhorro />
          </div>
        </section>

        <section id="como-funciona" className="seccion contenedor">
          <div className="seccion-titulo">
            <span className="eyebrow">La solución</span>
            <h2>5 pasos. Tu ERP andando.</h2>
            <p>Sin cursos, sin instalar nada y sin cambiar tu forma de trabajar.</p>
          </div>
          <div className="pasos-timeline">
            {pasos.map((p, i) => (
              <div key={p.titulo} className="pasos-paso">
                <span className="paso-num">{i + 1}</span>
                <div className="pasos-paso-texto">
                  <h3>{p.titulo}</h3>
                  <p>{p.texto}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="seccion contenedor">
          <div className="seccion-titulo seccion-titulo-centrado">
            <span className="eyebrow">Por qué Frondix</span>
            <h2>Tú no estructuras nada. Nosotros sí.</h2>
            <p>Ningún otro sistema arma tus módulos solo a partir de tu Excel desordenado. Esto es lo que ganas apenas lo subes.</p>
          </div>
          <div className="dif-lista">
            {diferenciadores.map((d) => (
              <div key={d.titulo} className="dif-item">
                <span className="dif-icono" aria-hidden="true">{d.icono}</span>
                <div>
                  <h3>{d.titulo}</h3>
                  <p>{d.texto}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="seccion seccion-suave">
          <div className="contenedor seccion-titulo-centrado">
            <span className="eyebrow">Números reales</span>
            <h2>Negocios de verdad ya están ordenando su Excel con Frondix</h2>
            <div className="grilla-3" style={{ marginTop: 10 }}>
              <div className="tarjeta" style={{ textAlign: "center" }}>
                <div style={{ fontSize: 36, fontWeight: 800, color: "var(--verde-700)" }}>35+</div>
                <p className="suave pequeno" style={{ margin: 0 }}>negocios con su cuenta activa</p>
              </div>
              <div className="tarjeta" style={{ textAlign: "center" }}>
                <div style={{ fontSize: 36, fontWeight: 800, color: "var(--verde-700)" }}>80+</div>
                <p className="suave pequeno" style={{ margin: 0 }}>módulos armados desde un Excel</p>
              </div>
              <div className="tarjeta" style={{ textAlign: "center" }}>
                <div style={{ fontSize: 36, fontWeight: 800, color: "var(--verde-700)" }}>1,000+</div>
                <p className="suave pequeno" style={{ margin: 0 }}>registros ya cargados y ordenados</p>
              </div>
            </div>
          </div>
        </section>

        <section className="seccion contenedor">
          <div className="seccion-titulo seccion-titulo-centrado">
            <span className="eyebrow">Sin rodeos</span>
            <h2>Factura electrónica real, sin salir de Frondix</h2>
            <p>
              Emite facturas y boletas válidas ante SUNAT directo desde tu cuenta, sin perder lo que Frondix ya hace
              bien: tu stock, tus ventas y tu ganancia real, ordenados en minutos desde tu propio Excel.
            </p>
          </div>
          <div className="grilla-2">
            {publicos.map((d) => (
              <div key={d.titulo} className="tarjeta">
                <span aria-hidden="true" style={{ fontSize: 28, display: "block", marginBottom: 10 }}>{d.icono}</span>
                <h3>{d.titulo}</h3>
                <p className="suave" style={{ margin: 0 }}>{d.texto}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="precios" className="seccion seccion-suave">
          <div className="contenedor">
            <div className="seccion-titulo">
              <span className="eyebrow">Sin letra pequeña</span>
              <h2>Empieza gratis, crece cuando lo necesites</h2>
              <p>Frondix ya funciona gratis para cargar tu Excel y ordenarlo. Pagar no es para empezar, es para cuando quieras subir de nivel la gestión.</p>
              <p style={{ fontWeight: 700, color: "var(--verde-700)" }}>
                El plan Mensual trae el primer mes gratis, sin pedirte tarjeta. Lo cancelas cuando quieras, sin
                contrato ni permanencia.
              </p>
            </div>
            <div className="precios precios-3 carrusel">
              <div className="tarjeta precio">
                <h3>Gratis</h3>
                <div className="precio-monto">S/ 0</div>
                <p className="suave pequeno">Para ordenar tus datos tú solo.</p>
                <ul>
                  <li>Un usuario</li>
                  <li>Todos los módulos que quieras</li>
                  <li>Formulario de carga y buscador</li>
                  <li>Stock que se ajusta solo, con alertas</li>
                </ul>
                <Link href="/signup" className="btn btn-secundario btn-bloque">Crear cuenta gratis</Link>
              </div>
              <div className="tarjeta precio precio-destacado">
                <h3>Mensual <span className="insignia" style={{ marginLeft: 6 }}>Recomendado</span></h3>
                <div className="precio-monto">S/ 50<small> /mes</small></div>
                <p className="suave pequeno">Para trabajar en equipo. Equivalente en tu moneda.</p>
                <p className="pequeno" style={{ fontWeight: 700, color: "var(--verde-700)", margin: "2px 0 0" }}>
                  Primer mes gratis. No pedimos tarjeta.
                </p>
                <ul>
                  <li>Todo lo del plan gratis</li>
                  <li>Invita a tu equipo con accesos por rol</li>
                  <li>Factura electrónica real ante SUNAT: 300 comprobantes/mes incluidos</li>
                  <li>
                    Seguimiento de clientes por WhatsApp: te avisamos a quién escribirle y el mensaje sale listo <span className="insignia insignia-sol">Envío automático: próximamente</span>
                  </li>
                </ul>
                <Link href="/signup" className="btn btn-primario btn-bloque">Empezar ahora</Link>
              </div>
              <div className="tarjeta precio">
                <h3>Anual</h3>
                <div className="precio-monto">S/ 500<small> /año</small></div>
                <p className="suave pequeno">Lo mismo que el plan mensual, pagando una vez al año.</p>
                <p className="pequeno" style={{ fontWeight: 700, color: "var(--verde-700)", margin: "2px 0 0" }}>
                  Ahorras S/ 100 al año (2 meses gratis).
                </p>
                <ul>
                  <li>Todo lo del plan mensual</li>
                  <li>Un solo cobro al año, sin recordatorios</li>
                </ul>
                <Link href="/signup" className="btn btn-secundario btn-bloque">Empezar ahora</Link>
              </div>
            </div>
          </div>
        </section>

        <section className="contenedor" style={{ paddingBottom: 56 }}>
          <div className="banda-cta">
            <h2>Despliega tu propio ERP hoy</h2>
            <p>Sube tu Excel y en 5 pasos tienes tu sistema funcionando. Toma menos de lo que tarda en enfriarse un café.</p>
            <Link href="/signup" className="btn btn-claro btn-grande">Empieza tus 5 pasos, gratis</Link>
            <p className="suave pequeno" style={{ marginTop: 10 }}>Sin contrato. Cancela cuando quieras.</p>
          </div>
        </section>

        <section id="agenda" className="seccion contenedor">
          <div className="seccion-titulo">
            <span className="eyebrow">¿Todavía tenés dudas?</span>
            <h2>Agenda una reunión de 20 minutos</h2>
            <p>Elegí un día y horario, dejanos tu correo y te confirmamos. Te mostramos Frondix armado para tu rubro puntual.</p>
          </div>
          <AgendaReunion />
        </section>
      </main>

      <footer className="pie">
        <div className="contenedor pie-fila">
          <Logo />
          <span>Tu ERP, listo en 5 pasos.</span>
        </div>
        <div className="contenedor" style={{ display: "flex", gap: 16, flexWrap: "wrap", paddingBottom: 20 }}>
          <Link href="/terminos" className="suave pequeno">Términos y condiciones</Link>
          <Link href="/politica-cambios" className="suave pequeno">Política de cambios y devoluciones</Link>
          <Link href="/libro-reclamaciones" className="suave pequeno">Libro de Reclamaciones</Link>
        </div>
      </footer>
    </>
  );
}
