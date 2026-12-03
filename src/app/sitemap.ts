import type { MetadataRoute } from "next";
import { LANDINGS_RUBRO } from "@/lib/landingsRubro";

// SEO técnico (plan de marketing, s3) -- sitemap generado, no a mano: cada landing
// nueva en src/lib/landingsRubro.ts entra sola la próxima vez que se compile.
const BASE_URL = "https://www.frondix.com";

export default function sitemap(): MetadataRoute.Sitemap {
  const paginasFijas: MetadataRoute.Sitemap = [
    { url: BASE_URL, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE_URL}/signup`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE_URL}/login`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE_URL}/terminos`, changeFrequency: "yearly", priority: 0.1 },
    { url: `${BASE_URL}/politica-cambios`, changeFrequency: "yearly", priority: 0.1 },
    { url: `${BASE_URL}/libro-reclamaciones`, changeFrequency: "yearly", priority: 0.1 },
  ];

  const landings: MetadataRoute.Sitemap = LANDINGS_RUBRO.map((l) => ({
    url: `${BASE_URL}/soluciones/${l.slug}`,
    changeFrequency: "monthly",
    priority: 0.9,
  }));

  return [...paginasFijas, ...landings];
}
