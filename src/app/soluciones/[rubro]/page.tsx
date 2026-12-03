import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import Logo from "@/components/Logo";
import { LANDINGS_RUBRO, landingPorSlug } from "@/lib/landingsRubro";
import { linkCampanaGoogleAds } from "@/lib/utm";

// Landing por rubro -- plan de marketing, s3 ("una landing corta por cada rubro,
// reusando las mismas 7 categorías que ya existen en el producto") y s4 (destino de
// las 7 campañas de búsqueda de Google Ads, una por rubro).
export async function generateStaticParams() {
  return LANDINGS_RUBRO.map((l) => ({ rubro: l.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ rubro: string }> }): Promise<Metadata> {
  const { rubro } = await params;
  const landing = landingPorSlug(rubro);
  if (!landing) return {};
  return {
    title: `${landing.h1} | Frondix`,
    description: landing.metaDescription,
  };
}

export default async function LandingRubroPage({ params }: { params: Promise<{ rubro: string }> }) {
  const { rubro } = await params;
  const landing = landingPorSlug(rubro);
  if (!landing) notFound();

  const ctaSignup = linkCampanaGoogleAds(landing.slug);

  return (
    <>
      <header className="cabecera">
        <div className="contenedor cabecera-fila">
          <Logo />
          <nav className="acciones" aria-label="Principal">
            <Link href="/login" className="btn btn-fantasma">Ingresar</Link>
            <Link href={ctaSignup} className="btn btn-primario">Probar gratis</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="contenedor hero">
          <div>
            <span className="eyebrow">{landing.eyebrow}</span>
            <h1>{landing.h1}</h1>
            <p className="entrada">{landing.intro}</p>
            <div className="hero-cta">
              <Link href={ctaSignup} className="btn btn-primario btn-grande">Pruébalo con tu propio Excel</Link>
              <a href="#agenda" className="btn btn-secundario btn-grande">Agenda una reunión</a>
            </div>
            <p className="ayuda" style={{ marginTop: 14 }}>Gratis para empezar. Sin tarjeta.</p>
          </div>

          <div className="tarjeta tarjeta-elevada maqueta" aria-hidden="true">
            <div className="maqueta-barra"><span /><span /><span /></div>
            {/* eslint-disable-next-line @next/next/no-img-element -- captura estática, no hace falta el pipeline de next/image para 7 imágenes fijas */}
            <img src={landing.captura} alt="" style={{ display: "block", width: "100%" }} />
          </div>
        </section>

        <section className="seccion contenedor">
          <div className="seccion-titulo">
            <span className="eyebrow">El problema</span>
            <h2>Si alguna de estas te suena, esto es para ti</h2>
          </div>
          <div className="grilla-4 carrusel">
            {landing.dolores.map((d) => (
              <div key={d.titulo} className="tarjeta dolor">
                <h3>{d.titulo}</h3>
                <p>{d.texto}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="seccion seccion-suave contenedor">
          <div className="seccion-titulo seccion-titulo-centrado">
            <span className="eyebrow">La solución</span>
            <h2>El módulo de {landing.moduloDestacado}, armado solo desde tu Excel</h2>
            <p>Sube tu Excel y Frondix lo convierte en un módulo de {landing.moduloDestacado} que no se rompe, con stock, alertas y reportes al día.</p>
          </div>
        </section>

        <section className="contenedor" style={{ paddingBottom: 56 }}>
          <div className="banda-cta">
            <h2>Pruébalo con tu propio Excel</h2>
            <p>Sube tu Excel y mira cómo queda tu módulo de {landing.moduloDestacado}. Toma menos de lo que tarda en enfriarse un café.</p>
            <Link href={ctaSignup} className="btn btn-claro btn-grande">Probar Frondix gratis</Link>
            <p className="suave pequeno" style={{ marginTop: 10 }}>Sin contrato. Cancela cuando quieras.</p>
          </div>
        </section>
      </main>

      <footer className="pie">
        <div className="contenedor pie-fila">
          <Logo />
          <span>Cultiva tu cartera de clientes.</span>
        </div>
      </footer>
    </>
  );
}
