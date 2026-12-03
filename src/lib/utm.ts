// UTMs de marketing -- plan de marketing, s8 ("requisito técnico: cada campaña y cada
// enlace de contenido debe llevar UTMs para separar orgánico de pagado en Analytics").
// Un solo lugar para armar los links, para que ninguna campaña/landing se publique sin ellos.
export function conUtm(
  destino: string,
  utm: { source: string; medium: string; campaign: string; content?: string }
): string {
  const url = new URL(destino, "https://www.frondix.com");
  url.searchParams.set("utm_source", utm.source);
  url.searchParams.set("utm_medium", utm.medium);
  url.searchParams.set("utm_campaign", utm.campaign);
  if (utm.content) url.searchParams.set("utm_content", utm.content);
  return url.pathname + url.search;
}

// Campañas de Google Ads por rubro (s4: "una campaña por cada uno de los 7 rubros,
// con su propia landing de destino"). El nombre de campaña coincide con el slug de
// la landing (src/lib/landingsRubro.ts) para que el reporte de Ads y el de Analytics
// se puedan cruzar sin traducir nombres a mano.
export function linkCampanaGoogleAds(slugRubro: string): string {
  return conUtm(`/soluciones/${slugRubro}`, {
    source: "google",
    medium: "cpc",
    campaign: `busqueda_${slugRubro}`,
  });
}

export function linkCampanaMarca(): string {
  return conUtm("/", { source: "google", medium: "cpc", campaign: "marca" });
}

export function linkRemarketingMeta(slugRubro: string): string {
  return conUtm(`/soluciones/${slugRubro}`, {
    source: "meta",
    medium: "remarketing",
    campaign: `remarketing_${slugRubro}`,
  });
}

// Enlace de un artículo del blog hacia la landing de su rubro (s3: "cada artículo
// termina con un CTA a la landing de ESE rubro").
export function linkArticuloALanding(slugRubro: string, slugArticulo: string): string {
  return conUtm(`/soluciones/${slugRubro}`, {
    source: "blog",
    medium: "organico",
    campaign: slugArticulo,
  });
}
