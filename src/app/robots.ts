import type { MetadataRoute } from "next";

// SEO técnico (plan de marketing, s3): permite indexar todo lo público, bloquea
// el dashboard y la API (no son páginas de contenido) y apunta al sitemap generado.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/dashboard", "/api", "/admin"] },
    sitemap: "https://www.frondix.com/sitemap.xml",
  };
}
